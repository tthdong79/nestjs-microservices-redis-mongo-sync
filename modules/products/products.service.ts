import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Product } from './schemas/product.schema';
import { REDIS } from '../cache/cache.module';
import type Redis from 'ioredis';
import { publishEvent } from '../common/event.publisher';

const TTL = 3600;

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private readonly model: Model<Product>,
    @Inject(REDIS) private readonly redis: Redis, // nếu chưa dùng cache: thêm dấu ? ở dưới this.redis?.*
  ) {}

  private key = (id: string) => `product:${id}`;

  async create(dto: any) {
    const doc = await this.model.create({ ...dto, lamport: 1 });
const obj = doc.toObject();
await this.redis?.set(this.key(String(obj._id)), JSON.stringify(obj), 'EX', 3600);
await publishEvent(this.redis, 'app:product', 'create', obj);
  }

  findAll() { return this.model.find().lean(); }

  async findOne(id: string) {
    const c = await this.redis?.get(this.key(id)); if (c) return JSON.parse(c);
    const doc = await this.model.findById(id).lean();
    if (!doc) throw new NotFoundException('Product not found');
    await this.redis?.set(this.key(id), JSON.stringify(doc), 'EX', TTL);
    return doc;
  }

  async update(id: string, dto: any) {
    const cur = await this.model.findById(id).lean();
    if (!cur) throw new NotFoundException('Product not found');
    const next = await this.model.findByIdAndUpdate(
      id, { ...dto, lamport: (cur.lamport ?? 0) + 1 }, { new: true }
    ).lean();
    await this.redis?.set(this.key(id), JSON.stringify(next), 'EX', TTL);
    await publishEvent(this.redis, 'app:product', 'update', next);

    return next;
  }

  async remove(id: string) {
  // (tuỳ chọn) lấy lamport từ cache/DB nếu cần
  let baseLamport = 0;
  const cached = await this.redis?.get(this.key(id));
  if (cached) baseLamport = JSON.parse(cached)?.lamport ?? 0;

  // ❗ KHÔNG xoá DB ở đây
  await publishEvent(this.redis, 'app:user', 'delete', {
    _id: id,
    lamport: baseLamport + 1,
  });

  // (tuỳ chọn) Xoá cache sớm để lần GET sau không trả dữ liệu cũ
  await this.redis?.del(this.key(id));

  return { accepted: true }; // đã gửi yêu cầu xoá, worker sẽ xử lý
}

}
