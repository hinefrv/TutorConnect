import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { StudyKind } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { DIFFICULTIES, GRADES, QUESTION_TYPES } from './study-content';
import type { Difficulty, Grade, QuestionType } from './study-content';
import { StudyService } from './study.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class LearnerQueryDto {
  @IsOptional() @IsUUID() learnerId?: string;
}

class SearchQueryDto extends LearnerQueryDto {
  @IsString() @MinLength(2) @MaxLength(300) q!: string;
}

class GenerateDto extends LearnerQueryDto {
  @IsEnum(StudyKind) kind!: StudyKind;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID(undefined, { each: true })
  bookingIds?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID(undefined, { each: true })
  fileIds?: string[];
  @IsOptional() @IsUUID() topicId?: string;
  @IsOptional() @IsBoolean() weak?: boolean;
  @IsOptional() @IsInt() @Min(3) @Max(20) count?: number;
  @IsOptional() @IsIn(DIFFICULTIES) difficulty?: Difficulty;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(QUESTION_TYPES, { each: true })
  types?: QuestionType[];
}

class AttemptDto {
  @IsArray() @ArrayMaxSize(50) answers!: unknown[];
}

class ReviewDto {
  @IsIn(GRADES) grade!: Grade;
}

/** Each person only ever reaches their own study material. */
@Controller('study')
@UseGuards(JwtAuthGuard)
export class StudyController {
  constructor(private readonly study: StudyService) {}

  @Get()
  overview(
    @Req() request: AuthenticatedRequest,
    @Query() query: LearnerQueryDto,
  ) {
    return this.study.overview(request.user, query.learnerId);
  }

  @Get('search')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  search(@Req() request: AuthenticatedRequest, @Query() query: SearchQueryDto) {
    return this.study.search(request.user, query.q, query.learnerId);
  }

  @Post('sets')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  generate(@Req() request: AuthenticatedRequest, @Body() dto: GenerateDto) {
    return this.study.generate(request.user, dto);
  }

  @Get('sets/:id')
  set(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.study.set(request.user, id);
  }

  @Delete('sets/:id')
  @HttpCode(204)
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.study.remove(request.user, id);
  }

  @Post('sets/:id/attempts')
  attempt(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttemptDto,
  ) {
    return this.study.attempt(request.user, id, dto.answers);
  }

  @Post('sets/:id/cards/:card')
  review(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('card', ParseIntPipe) card: number,
    @Body() dto: ReviewDto,
  ) {
    return this.study.review(request.user, id, card, dto.grade);
  }

  @Post('sets/:id/question-bank')
  questionBank(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.study.toQuestionBank(request.user, id);
  }

  @Post('plan/explain')
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  explain(@Req() request: AuthenticatedRequest, @Body() dto: LearnerQueryDto) {
    return this.study.explainPlan(request.user, dto.learnerId);
  }
}
