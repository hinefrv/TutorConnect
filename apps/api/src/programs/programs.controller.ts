import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AssignmentKind,
  FileKind,
  QuestionType,
  TopicStatus,
} from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { ATTACHMENT_MAX_SIZE_BYTES } from '../common/file-storage';
import type { MultipartFile } from '../common/file-storage';
import { CourseworkService } from './coursework.service';
import { LibraryService } from './library.service';
import { ProgramViewService } from './program-view.service';
import { ProgramInput } from './programs.dto';
import { ProgramsService } from './programs.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class RegisterDto {
  @IsOptional() @IsUUID() learnerId?: string;
}
class ReasonDto {
  @IsString() @MinLength(5) @MaxLength(1000) reason: string;
}
class MessageDto {
  @IsString() @MinLength(10) @MaxLength(2000) message: string;
}
class RescheduleDto {
  @IsDateString() startsAt: string;
}
class PlanDto {
  @IsOptional() @IsString() @MaxLength(4000) assessment?: string;
  @IsOptional() @IsString() @MaxLength(4000) goals?: string;
}
class TopicDto {
  @IsString() @MaxLength(100) stage: string;
  @IsString() @MinLength(1) @MaxLength(200) title: string;
}
class TopicPatchDto {
  @IsOptional() @IsString() @MaxLength(100) stage?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsEnum(TopicStatus) status?: TopicStatus;
}
class SessionTopicsDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  topicIds: string[];
}
class QuestionDto {
  @IsEnum(QuestionType) type: QuestionType;
  @IsString() @MinLength(3) @MaxLength(4000) prompt: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  options?: string[];

  @IsOptional() @IsInt() @Min(0) @Max(5) answer?: number;
  @IsInt() @Min(1) @Max(100) points: number;
  @IsOptional() @IsString() @MaxLength(100) tag?: string;
}
class AssignmentDto {
  @IsEnum(AssignmentKind) kind: AssignmentKind;
  @IsString() @MinLength(3) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(5000) instructions?: string;
  @IsOptional() @IsUUID() topicId?: string;
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsInt() @Min(1) @Max(240) timeLimitMinutes?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  questionIds?: string[];
}
class AnswersDto {
  @IsOptional() @IsObject() answers?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(20_000) text?: string;
}
class GradeDto {
  @IsOptional() @IsObject() scores?: Record<string, number>;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) score?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(1000) maxScore?: number;
  @IsOptional() @IsString() @MaxLength(4000) feedback?: string;
}
class AttachDto {
  @IsEnum(FileKind) kind: FileKind;
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsUUID() assignmentId?: string;
}
class ReuseDto extends AttachDto {
  @IsUUID() fileId: string;
}

const id = (name = 'id') => Param(name, ParseUUIDPipe);
const learner = () => Query('learnerId', new ParseUUIDPipe({ optional: true }));

@UseGuards(JwtAuthGuard)
@Controller()
export class ProgramsController {
  constructor(
    private readonly programs: ProgramsService,
    private readonly views: ProgramViewService,
    private readonly coursework: CourseworkService,
    private readonly files: LibraryService,
  ) {}

  /* Offers, registration, money */

  @Get('programs/offers')
  offers(
    @Req() req: AuthenticatedRequest,
    @Query('tutorId', new ParseUUIDPipe({ optional: true })) tutorId?: string,
  ) {
    return this.programs.offers(req.user, tutorId);
  }

  @Get('programs/mine')
  mine(@Req() req: AuthenticatedRequest, @learner() learnerId?: string) {
    return this.programs.mine(req.user, learnerId);
  }

  @Post('programs')
  create(@Req() req: AuthenticatedRequest, @Body() dto: ProgramInput) {
    return this.programs.create(req.user, dto);
  }

  @Put('programs/:id')
  update(
    @Req() req: AuthenticatedRequest,
    @id() programId: string,
    @Body() dto: ProgramInput,
  ) {
    return this.programs.update(req.user, programId, dto);
  }

  @Post('programs/:id/publish')
  @HttpCode(200)
  publish(@Req() req: AuthenticatedRequest, @id() programId: string) {
    return this.programs.publish(req.user, programId, true);
  }

  @Post('programs/:id/archive')
  @HttpCode(200)
  archive(@Req() req: AuthenticatedRequest, @id() programId: string) {
    return this.programs.publish(req.user, programId, false);
  }

  @Post('programs/:id/register')
  register(
    @Req() req: AuthenticatedRequest,
    @id() programId: string,
    @Body() dto: RegisterDto,
  ) {
    return this.programs.register(req.user, programId, dto.learnerId);
  }

  @Get('enrollments/:id')
  detail(@Req() req: AuthenticatedRequest, @id() enrollmentId: string) {
    return this.views.detail(req.user, enrollmentId);
  }

  @Post('enrollments/:id/pay')
  @HttpCode(200)
  pay(@Req() req: AuthenticatedRequest, @id() enrollmentId: string) {
    return this.programs.pay(req.user, enrollmentId);
  }

  @Post('enrollments/:id/cancel')
  @HttpCode(200)
  cancel(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: ReasonDto,
  ) {
    return this.programs.cancel(req.user, enrollmentId, dto.reason);
  }

  @Post('enrollments/:id/disputes')
  dispute(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: MessageDto,
  ) {
    return this.programs.dispute(req.user, enrollmentId, dto.message);
  }

  @Post('program-sessions/:id/reschedule')
  @HttpCode(200)
  reschedule(
    @Req() req: AuthenticatedRequest,
    @id() bookingId: string,
    @Body() dto: RescheduleDto,
  ) {
    return this.programs.reschedule(
      req.user,
      bookingId,
      new Date(dto.startsAt),
    );
  }

  /* Learning path */

  @Patch('enrollments/:id/plan')
  plan(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: PlanDto,
  ) {
    return this.views.updatePlan(req.user, enrollmentId, dto);
  }

  @Post('enrollments/:id/topics')
  addTopic(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: TopicDto,
  ) {
    return this.views.addTopic(req.user, enrollmentId, dto);
  }

  @Patch('enrollments/:id/topics/:topicId')
  updateTopic(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @id('topicId') topicId: string,
    @Body() dto: TopicPatchDto,
  ) {
    return this.views.updateTopic(req.user, enrollmentId, topicId, dto);
  }

  @Delete('enrollments/:id/topics/:topicId')
  removeTopic(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @id('topicId') topicId: string,
  ) {
    return this.views.removeTopic(req.user, enrollmentId, topicId);
  }

  @Put('enrollments/:id/sessions/:bookingId/topics')
  sessionTopics(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @id('bookingId') bookingId: string,
    @Body() dto: SessionTopicsDto,
  ) {
    return this.views.linkSession(
      req.user,
      enrollmentId,
      bookingId,
      dto.topicIds,
    );
  }

  /* Question bank, assignments, tests */

  @Get('questions')
  questions(@Req() req: AuthenticatedRequest) {
    return this.coursework.questions(req.user);
  }

  @Post('questions')
  addQuestion(@Req() req: AuthenticatedRequest, @Body() dto: QuestionDto) {
    return this.coursework.addQuestion(req.user, dto);
  }

  @Delete('questions/:id')
  removeQuestion(@Req() req: AuthenticatedRequest, @id() questionId: string) {
    return this.coursework.archiveQuestion(req.user, questionId);
  }

  @Post('enrollments/:id/assignments')
  assign(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: AssignmentDto,
  ) {
    return this.coursework.assign(req.user, enrollmentId, dto);
  }

  @Get('assignments/:id')
  assignment(@Req() req: AuthenticatedRequest, @id() assignmentId: string) {
    return this.coursework.view(req.user, assignmentId);
  }

  @Delete('assignments/:id')
  removeAssignment(
    @Req() req: AuthenticatedRequest,
    @id() assignmentId: string,
  ) {
    return this.coursework.remove(req.user, assignmentId);
  }

  @Post('assignments/:id/start')
  @HttpCode(200)
  start(@Req() req: AuthenticatedRequest, @id() assignmentId: string) {
    return this.coursework.start(req.user, assignmentId);
  }

  @Put('assignments/:id/answers')
  save(
    @Req() req: AuthenticatedRequest,
    @id() assignmentId: string,
    @Body() dto: AnswersDto,
  ) {
    return this.coursework.save(req.user, assignmentId, dto);
  }

  @Post('assignments/:id/submit')
  @HttpCode(200)
  submit(
    @Req() req: AuthenticatedRequest,
    @id() assignmentId: string,
    @Body() dto: AnswersDto,
  ) {
    return this.coursework.submit(req.user, assignmentId, dto);
  }

  @Put('assignments/:id/grade')
  grade(
    @Req() req: AuthenticatedRequest,
    @id() assignmentId: string,
    @Body() dto: GradeDto,
  ) {
    return this.coursework.grade(req.user, assignmentId, dto);
  }

  /* Files and library */

  @Get('library')
  library(@Req() req: AuthenticatedRequest, @learner() learnerId?: string) {
    return this.files.library(req.user, learnerId);
  }

  @Get('learning-files/mine')
  myFiles(@Req() req: AuthenticatedRequest) {
    return this.files.myFiles(req.user);
  }

  @Post('enrollments/:id/files')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: ATTACHMENT_MAX_SIZE_BYTES, files: 1 },
    }),
  )
  upload(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @UploadedFile() file: MultipartFile | undefined,
    @Body() dto: AttachDto,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.files.upload(req.user, enrollmentId, file, dto);
  }

  @Post('enrollments/:id/files/reuse')
  reuse(
    @Req() req: AuthenticatedRequest,
    @id() enrollmentId: string,
    @Body() dto: ReuseDto,
  ) {
    return this.files.reuse(req.user, enrollmentId, dto.fileId, dto);
  }

  @Get('learning-files/:id')
  async download(
    @Req() req: AuthenticatedRequest,
    @id() linkId: string,
  ): Promise<StreamableFile> {
    const file = await this.files.download(req.user, linkId);
    const info = await stat(file.path);
    return new StreamableFile(createReadStream(file.path), {
      type: file.mimeType,
      length: info.size,
      // Never rendered in the site's own origin.
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    });
  }

  @Delete('learning-files/:id')
  removeFile(@Req() req: AuthenticatedRequest, @id() linkId: string) {
    return this.files.removeLink(req.user, linkId);
  }
}
