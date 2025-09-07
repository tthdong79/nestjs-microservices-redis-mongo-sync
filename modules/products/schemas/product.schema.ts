import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ versionKey: false, timestamps: true })
export class Product {
  @Prop({ required: true }) name: string;
  @Prop({ required: true, min: 0 }) price: number;
  @Prop({ required: true, min: 0, default: 0 }) stock: number;
  @Prop({ default: 0 }) lamport: number;
}
export const ProductSchema = SchemaFactory.createForClass(Product);
