import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { SubjectsModule } from './subjects/subjects.module';
import { TutorsModule } from './tutors/tutors.module';
import { BookingsModule } from './bookings/bookings.module';
import { DocsModule } from './docs/docs.module';
import { PaymentsModule } from './payments/payments.module';
import { MessagesModule } from './messages/messages.module';
import { ReviewsModule } from './reviews/reviews.module';
import { WalletModule } from './wallet/wallet.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AccountModule } from './account/account.module';
import { AssistantModule } from './assistant/assistant.module';
import { SpeechModule } from './speech/speech.module';
import { LearningModule } from './learning/learning.module';
import { LessonsModule } from './lessons/lessons.module';
import { IntelligenceModule } from './intelligence/intelligence.module';
import { FamilyModule } from './family/family.module';
import { ProgramsModule } from './programs/programs.module';
import { AiModule } from './ai/ai.module';
import { StudyModule } from './study/study.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PrismaModule,
    AiModule,
    AuthModule,
    TutorsModule,
    AdminModule,
    SubjectsModule,
    BookingsModule,
    DocsModule,
    PaymentsModule,
    MessagesModule,
    ReviewsModule,
    WalletModule,
    NotificationsModule,
    AccountModule,
    AssistantModule,
    SpeechModule,
    LearningModule,
    LessonsModule,
    IntelligenceModule,
    FamilyModule,
    ProgramsModule,
    StudyModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
