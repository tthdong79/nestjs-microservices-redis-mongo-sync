import { Module } from '@nestjs/common';
import Redis from 'ioredis';

export const REDIS = Symbol('REDIS');

@Module({
  providers: [
    {
      provide: REDIS,
      useFactory: () => {
        // Dùng biến môi trường, fallback sang host `redis` (service name)
        const url = process.env.REDIS_URL || 'redis://:password123@redis:6379/0';

        const client = new Redis(url, {
          maxRetriesPerRequest: null,
          enableOfflineQueue: true,
          // lazyConnect: true // bật nếu muốn chủ động gọi client.connect()
        });

        console.log('[Redis] using', url);
        client.on('error', (e) => console.error('[Redis] error', e?.message || e));
        return client;
      },
    },
  ],
  exports: [REDIS], // ✅ Chỉ export REDIS thôi
})
export class CacheModule {}