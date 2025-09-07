// src/apps/worker/worker.module.ts
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../../modules/database/database.module';
import { CacheModule } from '../../../modules/cache/cache.module';
import { SharedModule } from '../../../modules/shared/shared.module';
import { SyncService } from '../../../modules/sync/sync.service';

@Module({
  imports: [
    DatabaseModule,
    CacheModule,
    SharedModule,  // ✅ có luôn UserModel + ProductModel
  ],
  providers: [SyncService],
})
export class WorkerModule {}
