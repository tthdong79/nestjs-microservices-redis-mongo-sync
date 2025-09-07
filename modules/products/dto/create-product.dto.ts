// src/modules/products/dto/create-product.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, Min } from 'class-validator';

export class CreateProductDto {
  @ApiProperty({ example: 'Phone' })
  @IsNotEmpty() name: string;

  @ApiProperty({ example: 199 })
  @IsNumber() @Min(0) price: number;

  @ApiProperty({ example: 5 })
  @IsNumber() @Min(0) stock: number;
}

// src/modules/products/dto/update-product.dto.ts
import { PartialType } from '@nestjs/swagger';
export class UpdateProductDto extends PartialType(CreateProductDto) {}
