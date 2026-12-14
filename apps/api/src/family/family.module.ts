import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminFamilyController } from './admin-family.controller';
import { FamilyController } from './family.controller';
import { FamilyService } from './family.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [FamilyController, AdminFamilyController],
  providers: [FamilyService],
})
export class FamilyModule {}
