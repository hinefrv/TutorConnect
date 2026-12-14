import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminProgramsController } from './admin-programs.controller';
import { CourseworkService } from './coursework.service';
import { LibraryService } from './library.service';
import { ProgramAccess } from './program-access';
import { ProgramViewService } from './program-view.service';
import { ProgramsController } from './programs.controller';
import { ProgramsService } from './programs.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [ProgramsController, AdminProgramsController],
  providers: [
    ProgramAccess,
    ProgramsService,
    ProgramViewService,
    CourseworkService,
    LibraryService,
  ],
})
export class ProgramsModule {}
