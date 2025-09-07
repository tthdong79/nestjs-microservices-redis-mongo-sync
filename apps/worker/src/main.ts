import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './app.module';

async function bootstrap() {
  const appContext = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['log', 'error', 'warn', 'debug', 'verbose'], // Kích hoạt verbose để xem chi tiết resolution
  });
}
bootstrap();