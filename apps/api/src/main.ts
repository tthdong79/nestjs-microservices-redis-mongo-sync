// apps/api/src/main.ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // (tuỳ chọn) prefix chung cho API
  // app.setGlobalPrefix('api');

  // Swagger only for dev (tuỳ bạn)
  const config = new DocumentBuilder()
    .setTitle('Project API')
    .setDescription('API documentation')
    .setVersion('1.0.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document); // -> /docs

  // Đặt PORT (đang dùng 3001 để tránh đụng 3000)
  const port = process.env.PORT ? Number(process.env.PORT) : 3001;
  await app.listen(port);
  console.log(`[API] Swagger: http://localhost:${port}/docs`);
}
bootstrap();
