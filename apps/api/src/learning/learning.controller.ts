import {
  Controller,
  Get,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { LearningService } from './learning.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class ReportQueryDto {
  @IsOptional() @IsUUID() learnerId?: string;
  @IsIn(['week', 'month']) period: 'week' | 'month';
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
}

@UseGuards(JwtAuthGuard)
@Controller()
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get('learning/me')
  me(@Req() request: AuthenticatedRequest) {
    return this.learning.me(request.user);
  }

  @Get('learning/overview')
  overview(
    @Req() request: AuthenticatedRequest,
    @Query('learnerId', new ParseUUIDPipe({ optional: true }))
    learnerId?: string,
  ) {
    return this.learning.overview(request.user, learnerId);
  }

  @Get('learning/reports')
  report(@Req() request: AuthenticatedRequest, @Query() query: ReportQueryDto) {
    return this.learning.report(request.user, query);
  }

  @Get('teaching/students')
  students(@Req() request: AuthenticatedRequest) {
    return this.learning.teachingStudents(request.user);
  }
}
