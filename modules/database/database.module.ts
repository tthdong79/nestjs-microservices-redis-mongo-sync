// src/modules/database/database.module.ts
import { Module, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

const mask = (u?: string) => (u ? u.replace(/:\/\/.*@/, '://***:***@') : '(undefined)');

@Module({
  imports: [
    // đảm bảo .env đã được load toàn cục
    ConfigModule.forRoot({ isGlobal: true }),

    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => {
        const envUrl  = process.env.MONGO_URL;
        const cfgUrl  = cfg.get<string>('database.uri'); // nếu bạn có registerAs('database', …)
        const final   = cfgUrl || envUrl || 'mongodb://admin:password123@127.0.0.1:27017/sync_app?authSource=admin';

        // LOG RÕ ràng 3 nguồn để tránh bị override mà không biết
        Logger.log(`[DB] env    = ${mask(envUrl)}`, 'DatabaseModule');
        Logger.log(`[DB] cfg    = ${mask(cfgUrl)}`, 'DatabaseModule');
        Logger.log(`[DB] final  = ${mask(final)}`,  'DatabaseModule');

        return {
          uri: final,
          // Không bắt buộc, nhưng khai báo rõ giúp dễ đọc:
          dbName: 'sync_app',
          serverSelectionTimeoutMS: 5000,
        };
      },
    }),
  ],
  exports: [MongooseModule],
})
export class DatabaseModule {}
