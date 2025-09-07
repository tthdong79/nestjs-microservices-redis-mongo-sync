// apps/api/src/app.module.ts
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../../modules/database/database.module';
import { HealthModule } from '../../../modules/health/health.module';
import { CacheModule } from '../../../modules/cache/cache.module';
import { UsersModule } from '../../../modules/users/users.module';
import { ProductsModule } from '../../../modules/products/products.module';


@Module({
  imports: [

    HealthModule,
    DatabaseModule,
    CacheModule,
    UsersModule,
    ProductsModule,
  ],
})
export class AppModule {}
