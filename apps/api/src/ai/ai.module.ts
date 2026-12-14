import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AiGateway } from './ai-gateway.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [AiGateway],
  exports: [AiGateway],
})
export class AiModule {}
