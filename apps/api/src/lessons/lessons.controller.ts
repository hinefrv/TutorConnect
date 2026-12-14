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
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { RecordingSource } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { safeOriginalName } from '../common/file-storage';
import { LessonsService } from './lessons.service';
import { MAX_PARTS, RecordingsService } from './recordings.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class ConsentDto {
  @IsString()
  @MaxLength(20)
  termsVersion: string;
}

class CreateRecordingDto {
  @IsEnum(RecordingSource)
  source: RecordingSource;

  @Matches(/^(audio|video)\/[\w.+-]+(;\s*codecs=[\w.,"+-]+)?$/)
  mimeType: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;
}

class CompleteRecordingDto {
  @IsInt()
  @Min(1)
  @Max(MAX_PARTS)
  partCount: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  @Min(0, { each: true })
  markers?: number[];
}

@UseGuards(JwtAuthGuard)
@Controller()
export class LessonsController {
  constructor(
    private readonly lessons: LessonsService,
    private readonly recordings: RecordingsService,
  ) {}

  @Get('lessons/:bookingId')
  view(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.lessons.view(request.user, id);
  }

  @Post('lessons/:bookingId/start')
  @HttpCode(200)
  start(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.lessons.start(request.user, id);
  }

  @Post('lessons/:bookingId/end')
  @HttpCode(200)
  end(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.lessons.end(request.user, id);
  }

  @Post('lessons/:bookingId/join')
  @HttpCode(200)
  join(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.lessons.join(request.user, id);
  }

  @Put('lessons/:bookingId/consent')
  consent(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
    @Body() dto: ConsentDto,
  ) {
    return this.lessons.grantConsent(request.user, id, dto.termsVersion);
  }

  @Delete('lessons/:bookingId/consent')
  revoke(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.lessons.revokeConsent(request.user, id);
  }

  @Post('lessons/:bookingId/recordings')
  create(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
    @Body() dto: CreateRecordingDto,
  ) {
    return this.recordings.create(request.user, id, {
      ...dto,
      fileName: dto.fileName ? safeOriginalName(dto.fileName) : undefined,
    });
  }

  @Get('recordings/:id/parts')
  parts(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recordings.parts(request.user, id);
  }

  /** The body is the raw bytes (application/octet-stream), read as a stream. */
  @Put('recordings/:id/parts/:index')
  addPart(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('index', ParseIntPipe) index: number,
  ) {
    return this.recordings.addPart(request.user, id, index, request);
  }

  @Post('recordings/:id/complete')
  @HttpCode(200)
  complete(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteRecordingDto,
  ) {
    return this.recordings.complete(request.user, id, dto);
  }

  @Get('recordings/:id/transcript')
  transcript(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recordings.transcript(request.user, id);
  }

  @Get('recordings/:id/audio')
  async audio(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ) {
    const file = await this.recordings.audioFile(request.user, id);
    // Express serves byte ranges, which is what lets the player seek.
    response.sendFile(file.path, {
      headers: {
        'content-type': file.mimeType,
        'cache-control': 'private, no-store',
      },
    });
  }

  @Post('recordings/:id/retry')
  @HttpCode(200)
  retry(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recordings.retry(request.user, id);
  }

  @Delete('recordings/:id')
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recordings.remove(request.user, id);
  }
}
