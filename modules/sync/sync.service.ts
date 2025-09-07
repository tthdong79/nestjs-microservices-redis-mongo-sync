import {
  Injectable,
  Inject,
  OnModuleInit,
  OnModuleDestroy,
  Logger, 
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type Redis from 'ioredis';
import { REDIS } from '../cache/cache.module';

import { User } from '../users/schemas/user.schema';
import { Product } from '../products/schemas/product.schema';

type XMessage = [string, (string | number)[]];
type XReadResp = [string, XMessage[]][] | null;
type DocWithLamport = { _id: string; lamport?: number } & Record<string, any>;

@Injectable()
export class SyncService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(SyncService.name);
  private isShuttingDown = false;
  private activeConsumers = new Set<Promise<void>>();

  private readonly GROUP = 'cg-sync';
  private readonly MIN_IDLE_MS = 5_000; // XAUTOCLAIM min idle
  private readonly IDEMPOTENCY_TTL = 60 * 60 * 24; // 24h

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @InjectModel(User.name) private readonly uModel: Model<User>,
    @InjectModel(Product.name) private readonly pModel: Model<Product>,
  ) {}

  async onModuleInit() {
    if (process.env.SYNC_WORKER_ENABLED !== 'true') {
      this.log.warn('Worker OFF (set SYNC_WORKER_ENABLED=true để bật)');
      return;
    }

    await this.initializeStreams();
    this.startConsumers();
  }

  async onModuleDestroy() {
    this.log.log('Gracefully shutting down sync service...');
    this.isShuttingDown = true;
    await Promise.allSettled(this.activeConsumers);
    this.log.log('Sync service shutdown complete');
  }

  /** Tự tạo group/stream nếu thiếu */
  private async ensureGroup(stream: 'app:user' | 'app:product') {
    try {
      await this.redis.xgroup('CREATE', stream, this.GROUP, '$', 'MKSTREAM');
      this.log.log(`(self-heal) Created group ${this.GROUP} for ${stream}`);
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (msg.includes('BUSYGROUP')) return; // đã tồn tại
      this.log.error(`(self-heal) Create group failed for ${stream}: ${msg}`);
    }
  }

  private includesNoGroup(err: any): boolean {
    const s = String(err?.message || '');
    // Redis trả dạng: "NOGROUP No such key 'app:user' or consumer group 'cg-sync' ..."
    return s.includes('NOGROUP') || s.includes('No such key') && s.includes(this.GROUP);
  }

  private async initializeStreams() {
    const streams: Array<'app:user' | 'app:product'> = ['app:user', 'app:product'];
    for (const stream of streams) {
      await this.ensureGroup(stream);
    }
  }

  private startConsumers() {
    const u = this.consume('app:user', this.uModel);
    const p = this.consume('app:product', this.pModel);
    this.activeConsumers.add(u);
    this.activeConsumers.add(p);
  }

  private async consume(stream: 'app:user' | 'app:product', model: Model<any>) {
    const consumer = `c-${process.pid}-${Math.random().toString(36).slice(2, 7)}`;
    this.log.log(`Consuming ${stream} as ${consumer}`);

    // Reclaim pending chạy song song
    this.activeConsumers.add(this.reclaimPending(stream, this.GROUP, consumer, model));

    let consecutiveErrors = 0;

    while (!this.isShuttingDown) {
      try {
        const resp = (await this.redis.xreadgroup(
          'GROUP',
          this.GROUP,
          consumer,
          'COUNT',
          50,
          'BLOCK',
          3000,
          'STREAMS',
          stream,
          '>',
        )) as XReadResp;

        if (!resp) continue;
        consecutiveErrors = 0;

        for (const [, msgs] of resp) {
          for (const [msgId, kv] of msgs) {
            if (this.isShuttingDown) return;
            try {
              await this.processMessage(stream, msgId, kv, model, this.GROUP);
            } catch (err) {
              this.log.error(`Process error on ${stream}:${msgId} → ${(err as any)?.message}`);
              await this.handleFailedMessage(stream, msgId, kv, this.GROUP, err);
            }
          }
        }
      } catch (err: any) {
        if (this.includesNoGroup(err)) {
          this.log.warn(`[${stream}] NOGROUP detected → re-create group then retry...`);
          await this.ensureGroup(stream);
          await this.delay(1000);
          continue; // quay lại vòng lặp đọc
        }

        const backoff = Math.min(30_000, 1_000 * Math.pow(2, ++consecutiveErrors - 1));
        if (this.isConnectionError(err)) {
          this.log.warn(
            `Connection error in ${stream} (attempt ${consecutiveErrors}): ${err?.message}. Retrying in ${backoff}ms...`,
          );
        } else {
          this.log.error(`Unexpected error in ${stream}: ${err?.message}`);
        }
        await this.delay(backoff);
      }
    }

    this.log.log(`Consumer for ${stream} stopped`);
  }

private async processMessage(
  stream: string,
  msgId: string,
  kv: (string | number)[],
  model: Model<any>,
  group: string,
) {
  // parse kv → obj/version/payload
  const obj: Record<string, string> = {};
  for (let i = 0; i < kv.length; i += 2) obj[kv[i] as string] = String(kv[i + 1]);

  const payload = JSON.parse(obj.payload ?? '{}');
  const ver = JSON.parse(obj.version ?? '{}'); // { lamport, ts }

  // ❌ BỎ đoạn set idempotency sớm ở đây
  // const ok = await this.redis.set(... 'NX'); if (!ok) { xack... return }

  // 1) Làm việc với Mongo (idempotent nhờ upsert + lamport)
  if (obj.op === 'delete') {
    await model.deleteOne({ _id: payload._id });
    this.log.debug(`Deleted ${stream}:${payload._id}`);
  } else {
    const existing = await model.findById(payload._id).lean<{ lamport?: number }>().exec();
    const shouldApply = !existing || (ver.lamport ?? 0) > (existing.lamport ?? 0);

    if (shouldApply) {
      await model.updateOne(
        { _id: payload._id },
        { $set: { ...payload, lamport: ver.lamport } },
        { upsert: true },
      );
      this.log.debug(`UPSERT OK ${stream}:${payload._id} (lamport ${ver.lamport})`);
    } else {
      this.log.debug(
        `Skip outdated ${stream}:${payload._id} (incoming ${ver.lamport} <= current ${existing?.lamport})`,
      );
    }
  }

  // 2) Sau khi Mongo OK mới đánh dấu processed + ACK (một transaction Redis)
  await this.redis
    .multi()
    .set(`processed:${obj.eventId}`, '1', 'EX', this.IDEMPOTENCY_TTL, 'NX') // best-effort
    .xack(stream, group, msgId)
    .exec();
}


  private async handleFailedMessage(
    stream: string,
    msgId: string,
    kv: (string | number)[],
    group: string,
    err?: any,
  ) {
    const msg = String(err?.message || '');

    const isRetryable =
      this.isConnectionError(err) ||
      msg.includes('Authentication failed') ||
      msg.includes('Server selection timed out') ||
      msg.includes('Topology is closed');

    if (isRetryable) {
      // KHÔNG ACK: để lại pending cho reclaim xử lý khi DB hồi
      this.log.warn(`Keep pending (no ACK) ${stream}:${msgId} → ${msg}`);
      return;
    }

    // Không retry được → đẩy DLQ + ACK
    try {
      await this.redis.xadd(
        `dlq:${stream}`,
        '*',
        'originalMsgId',
        msgId,
        'failedAt',
        Date.now().toString(),
        'rawData',
        JSON.stringify(kv),
        'error',
        msg,
      );
    } catch (dlqErr) {
      this.log.error(`Failed to add message to DLQ: ${(dlqErr as any)?.message}`);
    }

    await this.redis.xack(stream, group, msgId);
  }

  private async reclaimPending(
    stream: 'app:user' | 'app:product',
    group: string,
    consumer: string,
    model: Model<any>,
  ) {
    this.log.log(`Reclaim loop started for ${stream} by ${consumer}`);
    while (!this.isShuttingDown) {
      try {
        const [nextId, entries] = (await (this.redis as any).xautoclaim(
          stream,
          group,
          consumer,
          this.MIN_IDLE_MS,
          '0-0',
          'COUNT',
          50,
        )) as [string, [string, (string | number)[]][]];

        if (entries?.length) {
          for (const [msgId, kv] of entries) {
            try {
              await this.processMessage(stream, msgId, kv, model, group);
              this.log.debug(`RECLAIMED+ACK ${stream}:${msgId}`);
            } catch (err) {
              this.log.error(
                `Reclaim process error on ${stream}:${msgId} → ${(err as any)?.message}`,
              );
              await this.handleFailedMessage(stream, msgId, kv, group, err);
            }
          }
        } else {
          await this.delay(1000);
        }
      } catch (err: any) {
        if (this.includesNoGroup(err)) {
          this.log.warn(`[${stream}] NOGROUP in reclaim → re-create group then retry...`);
          await this.ensureGroup(stream);
          await this.delay(1000);
          continue;
        }
        this.log.error(`reclaimPending ${stream} error: ${err?.message}`);
        await this.delay(2000);
      }
    }
    this.log.log(`Reclaim loop stopped for ${stream}`);
  }

  // ——— Utils ———

  private delay(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
  }

  private isConnectionError(error: any): boolean {
    const codes = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE'];
    return (
      codes.some((c) => error?.code === c || error?.message?.includes(c)) ||
      error?.name === 'MongoNetworkError' ||
      error?.name === 'MongooseServerSelectionError'
    );
  }

  async getConsumerGroupInfo(stream: string) {
    try {
      const info = await this.redis.xinfo('GROUPS', stream);
      return info;
    } catch (err) {
      this.log.error(`Failed to get info for stream ${stream}: ${(err as any)?.message}`);
      return null;
    }
  }

  async processPendingMessages(stream: 'app:user' | 'app:product') {
    const group = this.GROUP;
    const model = stream === 'app:user' ? this.uModel : this.pModel;
    const consumer = `recovery-${process.pid}-${Math.random().toString(36).slice(2, 5)}`;
    let processed = 0;

    while (true) {
      const [, entries] = (await (this.redis as any).xautoclaim(
        stream,
        group,
        consumer,
        this.MIN_IDLE_MS,
        '0-0',
        'COUNT',
        100,
      )) as [string, [string, (string | number)[]][]];

      if (!entries?.length) break;

      for (const [msgId, kv] of entries) {
        try {
          await this.processMessage(stream, msgId, kv, model, group);
          processed++;
        } catch (err) {
          await this.handleFailedMessage(stream, msgId, kv, group, err);
        }
      }
    }

    this.log.log(`Manual reclaim processed ${processed} entries for ${stream}`);
  }
}
