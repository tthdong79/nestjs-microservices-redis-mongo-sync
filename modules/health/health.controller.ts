import { Controller, Get } from '@nestjs/common';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly svc: HealthService) {}
  @Get()        status()    { return this.svc.status(); }
  @Get('mongo') pingMongo() { return this.svc.pingMongo(); }
  @Get('redis') pingRedis() { return this.svc.pingRedis(); }
}
