import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TutorsModule } from '../tutors/tutors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminOperationsController } from './admin-operations.controller';
import { AdminOperationsService } from './admin-operations.service';
import { AdminTutorsController } from './admin-tutors.controller';

import { AdminSystemController } from './admin-system.controller';
import { AdminSystemService } from './admin-system.service';

@Module({
  imports: [PrismaModule, TutorsModule, NotificationsModule, BookingsModule],
  controllers: [
    AdminTutorsController,
    AdminOperationsController,
    AdminSystemController,
  ],
  providers: [AdminOperationsService, AdminSystemService],
})
export class AdminModule {}
