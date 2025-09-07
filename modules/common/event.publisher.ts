// modules/common/event.publisher.ts
import type Redis from 'ioredis';
import { randomUUID } from 'crypto';

type Fields = Record<string, any>;

// Overloads (để TS không báo lỗi)
export async function publishEvent(redis: Redis, stream: string, fields: Fields): Promise<string>;
export async function publishEvent(
  redis: Redis,
  stream: string,
  op: string,
  payload: Fields,
): Promise<string>;

// Triển khai: chấp nhận 3 hoặc 4 tham số
export async function publishEvent(
  redis: Redis,
  stream: string,
  arg3: any,
  arg4?: Fields,
): Promise<string> {
  const [, entity = 'unknown'] = String(stream).split(':'); // "app:user" -> ["app","user"]

  // Chuẩn hoá envelope
  let op: string | undefined;
  let payload: Fields | undefined;
  let fields: Fields;

  if (typeof arg3 === 'string') {
    // Kiểu cũ: (redis, stream, 'create'|'update'|'delete', payload)
    op = arg3;
    payload = arg4 ?? {};
    fields = {};
  } else {
    // Kiểu mới: (redis, stream, { ...fields })
    fields = arg3 ?? {};
    op = fields.op;
    payload = fields.payload ?? fields; // cho phép truyền sẵn payload
  }

  // Lấy lamport nếu có trong payload/version
  const lamportFromPayload = Number(payload?.lamport ?? fields?.version?.lamport ?? 1);
  const envelope: Fields = {
    eventId: fields.eventId ?? randomUUID(),
    entity: fields.entity ?? entity,
    op: op ?? fields.op ?? 'unknown',
    version: {
      lamport: lamportFromPayload > 0 ? lamportFromPayload : 1,
      ts: Date.now(),
    },
    payload, // chính là user/product data bạn truyền vào
    source: fields.source ?? 'api',
  };

  // Flatten key-value cho XADD
  const flat: (string | number)[] = [];
  for (const [k, v] of Object.entries(envelope)) {
    flat.push(k, typeof v === 'string' ? v : JSON.stringify(v));
  }

  return redis.xadd(stream, '*', ...flat);
}
