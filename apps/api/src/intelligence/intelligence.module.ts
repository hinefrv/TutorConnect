import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { LessonsModule } from '../lessons/lessons.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminAiController } from './admin-ai.controller';
import { AiOperationsService } from './ai-operations.service';
import { IntelligenceController } from './intelligence.controller';
import { RecordsService } from './records.service';
import { SummaryWorker } from './summary.worker';

@Module({
  imports: [PrismaModule, AuthModule, LessonsModule, KnowledgeModule],
  controllers: [IntelligenceController, AdminAiController],
  providers: [RecordsService, SummaryWorker, AiOperationsService],
})
export class IntelligenceModule {}
