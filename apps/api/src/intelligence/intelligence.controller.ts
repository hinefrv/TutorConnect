import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { RecordsService } from './records.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class ItemDto {
  @IsString()
  @MaxLength(64)
  id: string;

  @IsString()
  @MaxLength(1000)
  text: string;
}

const items = () => [
  IsOptional(),
  IsArray(),
  ArrayMaxSize(60),
  ValidateNested({ each: true }),
  Type(() => ItemDto),
];
const ItemList = (): PropertyDecorator => (target, key) =>
  items().forEach((decorate) => decorate(target, key));

class ReportDto {
  @ItemList() overview?: ItemDto[];
  @ItemList() topics?: ItemDto[];
  @ItemList() keyKnowledge?: ItemDto[];
  @ItemList() definitions?: ItemDto[];
  @ItemList() review?: ItemDto[];
  @ItemList() exercises?: ItemDto[];
  @ItemList() unclear?: ItemDto[];

  @IsOptional() @IsString() @MaxLength(4000) tutorComment?: string;
  @IsOptional() @IsString() @MaxLength(4000) homework?: string;
  @IsOptional() @IsString() @MaxLength(4000) nextPlan?: string;
}

class NoteDto {
  @IsString()
  @MaxLength(10_000)
  content: string;
}

class TextDto {
  @IsString()
  @MaxLength(5000)
  text: string;
}

class HighlightDto {
  @IsBoolean()
  highlighted: boolean;
}

@UseGuards(JwtAuthGuard)
@Controller()
export class IntelligenceController {
  constructor(private readonly records: RecordsService) {}

  @Get('journal')
  journal(
    @Req() request: AuthenticatedRequest,
    @Query('learnerId', new ParseUUIDPipe({ optional: true }))
    learnerId?: string,
  ) {
    return this.records.journal(request.user, learnerId);
  }

  @Get('lesson-records/:bookingId')
  view(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.records.view(request.user, id);
  }

  @Put('lesson-records/:bookingId/ai-consent')
  agree(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.records.setAiConsent(request.user, id, true);
  }

  @Delete('lesson-records/:bookingId/ai-consent')
  withdraw(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.records.setAiConsent(request.user, id, false);
  }

  @Post('lesson-records/:bookingId/summary')
  @HttpCode(200)
  summarise(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.records.requestSummary(request.user, id);
  }

  @Put('lesson-records/:bookingId/report')
  save(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
    @Body() dto: ReportDto,
  ) {
    return this.records.saveReport(request.user, id, dto);
  }

  @Post('lesson-records/:bookingId/report/publish')
  @HttpCode(200)
  publish(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
  ) {
    return this.records.publish(request.user, id);
  }

  @Put('lesson-records/:bookingId/note')
  note(
    @Req() request: AuthenticatedRequest,
    @Param('bookingId', ParseUUIDPipe) id: string,
    @Body() dto: NoteDto,
  ) {
    return this.records.saveNote(request.user, id, dto.content);
  }

  @Put('transcript-segments/:id')
  edit(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TextDto,
  ) {
    return this.records.editSegment(request.user, id, dto.text);
  }

  @Get('transcript-segments/:id/edits')
  edits(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.records.history(request.user, id);
  }

  @Put('transcript-segments/:id/highlight')
  highlight(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HighlightDto,
  ) {
    return this.records.highlight(request.user, id, dto.highlighted);
  }
}
