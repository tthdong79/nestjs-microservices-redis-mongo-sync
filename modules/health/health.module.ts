import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { DatabaseModule } from '../database/database.module';   // để có Mongo connection
import { CacheModule } from '../cache/cache.module';   

@Module({
  imports: [DatabaseModule, CacheModule],                       // <<— thêm CacheModule vào imports
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
