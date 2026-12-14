import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminRecordingsController } from './admin-recordings.controller';
import { LessonsController } from './lessons.controller';
import { LessonsService } from './lessons.service';
import { RecordingsService } from './recordings.service';
import { TranscriptionWorker } from './transcription.worker';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [LessonsController, AdminRecordingsController],
  providers: [LessonsService, RecordingsService, TranscriptionWorker],
  exports: [LessonsService],
})
export class LessonsModule {}
