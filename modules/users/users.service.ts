// users.service.ts
import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User } from './schemas/user.schema';
import { REDIS } from '../cache/cache.module';
import type Redis from 'ioredis';
import { publishEvent } from '../common/event.publisher';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly model: Model<User>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private key = (id: string) => `user:${id}`;
  private readonly TTL = 3600;
  private get AP() { return process.env.WRITE_BEHIND === 'true'; }

  private async nextLamport(id: string) {
    try {
      const cached = await this.redis?.get(this.key(id));
      if (cached) return (JSON.parse(cached)?.lamport ?? 0) + 1;
    } catch {}
    const cur = await this.model.findById(id).select('lamport').lean().catch(() => null);
    return ((cur?.lamport ?? 0) + 1);
  }

  // ===== CREATE =====
  async create(dto: any) {
    const { _id: _ignore, ...rest } = dto ?? {};

    if (this.AP) {
      const _id = new Types.ObjectId().toHexString();
      const now = new Date();
      const obj = { _id, ...rest, lamport: 1, createdAt: now, updatedAt: now };

      await this.redis.set(this.key(_id), JSON.stringify(obj), 'EX', this.TTL);
      await publishEvent(this.redis, 'app:user', 'create', obj); // publish chắc chắn
      return { accepted: true, _id, ...obj };
    }

    // CP/hybrid
    const doc = await this.model.create({ ...rest, lamport: 1 });
    const obj = doc.toObject();
    await this.redis.set(this.key(String(obj._id)), JSON.stringify(obj), 'EX', this.TTL);
    await publishEvent(this.redis, 'app:user', 'create', obj);
    return obj;
  }

  // ===== READ =====
  findAll() {
    return this.model.find().lean(); // có thể giữ simple
  }

  async findOne(id: string) {
    const cached = await this.redis?.get(this.key(id));
    if (cached) return JSON.parse(cached);

    const doc = await this.model.findById(id).lean();
    if (!doc) throw new NotFoundException('User not found');

    await this.redis?.set(this.key(id), JSON.stringify(doc), 'EX', this.TTL);
    return doc;
  }

  // ===== UPDATE =====
  async update(id: string, dto: any) {
    if (this.AP) {
      const now = new Date();
      const lamport = await this.nextLamport(id);
      const cached = await this.redis?.get(this.key(id));
      const base = cached ? JSON.parse(cached) : { _id: id };

      const next = { ...base, ...dto, _id: id, lamport, updatedAt: now };
      await this.redis?.set(this.key(id), JSON.stringify(next), 'EX', this.TTL);
      await publishEvent(this.redis, 'app:user', 'update', next);
      return { accepted: true, _id: id, ...next };
    }

    // CP/hybrid (chạm DB)
    const cur = await this.model.findById(id).lean();
    if (!cur) throw new NotFoundException('User not found');

    const next = await this.model.findByIdAndUpdate(
      id,
      { ...dto, lamport: (cur.lamport ?? 0) + 1 },
      { new: true },
    ).lean();

    await this.redis?.set(this.key(id), JSON.stringify(next), 'EX', this.TTL);
    await publishEvent(this.redis, 'app:user', 'update', next);
    return next;
  }

  // ===== DELETE =====
  async remove(id: string) {
    if (this.AP) {
      const lamport = await this.nextLamport(id);
      await this.redis?.del(this.key(id)); // xoá ngay để GET không thấy nữa
      await publishEvent(this.redis, 'app:user', 'delete', { _id: id, lamport });
      return { accepted: true };
    }

    // CP/hybrid (chạm DB)
    const cur = await this.model.findById(id).lean();
    await this.model.deleteOne({ _id: id });
    await this.redis?.del(this.key(id));
    const lamport = (cur?.lamport ?? 0) + 1;
    await publishEvent(this.redis, 'app:user', 'delete', { _id: id, lamport });
    return { deleted: true };
  }
}
