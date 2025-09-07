// src/modules/products/products.module.ts
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { SharedModule } from '../shared/shared.module';
import { Product, ProductSchema } from './schemas/product.schema';
import { CacheModule } from '../cache/cache.module';

@Module({
  imports: [
    SharedModule,
    CacheModule,
    MongooseModule.forFeature([{ name: Product.name, schema: ProductSchema }]),
  ],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [
    ProductsService,
    MongooseModule, // 👈 QUAN TRỌNG
  ],
})
export class ProductsModule {}
