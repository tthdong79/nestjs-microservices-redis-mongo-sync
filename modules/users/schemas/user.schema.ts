// src/modules/users/schemas/user.schema.ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ versionKey: false, timestamps: true })
export class User {
  @Prop({ required: true }) name: string;
  @Prop({ required: true, unique: true }) email: string; // unique ở email thì OK
  @Prop({ default: 0 }) lamport: number;
}
export const UserSchema = SchemaFactory.createForClass(User);
