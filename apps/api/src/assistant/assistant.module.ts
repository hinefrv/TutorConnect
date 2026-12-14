import { Module } from '@nestjs/common';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { StudyModule } from '../study/study.module';
import { BookingsModule } from '../bookings/bookings.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { SubjectsModule } from '../subjects/subjects.module';
import { TutorsModule } from '../tutors/tutors.module';
import { WalletModule } from '../wallet/wallet.module';
import { AssistantToolsService } from './assistant-tools.service';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { StudyToolsService } from './study-tools.service';

@Module({
  imports: [
    TutorsModule,
    SubjectsModule,
    ReviewsModule,
    BookingsModule,
    PaymentsModule,
    WalletModule,
    KnowledgeModule,
    StudyModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantService, AssistantToolsService, StudyToolsService],
})
export class AssistantModule {}
