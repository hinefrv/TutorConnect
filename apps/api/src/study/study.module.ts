import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StudyDataService } from './study-data.service';
import { StudyIdentity } from './study-identity';
import { StudyController } from './study.controller';
import { StudyService } from './study.service';

@Module({
  imports: [PrismaModule, AuthModule, KnowledgeModule],
  controllers: [StudyController],
  providers: [StudyService, StudyIdentity, StudyDataService],
  exports: [StudyIdentity, StudyDataService],
})
export class StudyModule {}
