import { Injectable, Inject } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { REDIS } from '../cache/cache.module';
import Redis from 'ioredis';

@Injectable()
export class HealthService {
  constructor(
    @InjectConnection() private readonly conn: Connection,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async pingMongo() {
    const db = this.conn.db;
    if (!db) return { ok: false, error: 'Mongo not connected' };
    await db.admin().command({ ping: 1 });
    return { ok: true };
  }

  async pingRedis() {
    const pong = await this.redis.ping().catch(() => null);
    return pong === 'PONG' ? { ok: true, pong } : { ok: false, error: 'Redis not connected' };
  }

  status() { return { ok: true, ts: new Date().toISOString() }; }
}
