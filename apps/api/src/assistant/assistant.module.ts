import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { SubjectsModule } from '../subjects/subjects.module';
import { TutorsModule } from '../tutors/tutors.module';
import { WalletModule } from '../wallet/wallet.module';
import { AssistantToolsService } from './assistant-tools.service';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';

@Module({
  imports: [
    TutorsModule,
    SubjectsModule,
    ReviewsModule,
    BookingsModule,
    PaymentsModule,
    WalletModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantService, AssistantToolsService],
})
export class AssistantModule {}
