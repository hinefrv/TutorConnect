import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { TutorDocumentType } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TutorsService } from './tutors.service';
import { UpsertTutorProfileDto } from './dto/upsert-tutor-profile.dto';
import {
  CreateAvailabilitySlotDto,
  DeleteAvailabilitySlotDto,
  MyTutorAvailabilityQueryDto,
} from './dto/tutor-availability.dto';
import { sendPrivateFile } from '../common/send-private-file';

type AuthenticatedRequest = Request & {
  user: AuthenticatedUser;
};

type MultipartFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

@UseGuards(JwtAuthGuard)
@Controller('tutors')
export class TutorsController {
  constructor(private readonly tutorsService: TutorsService) {}

  @Get('me')
  getMyProfile(@Req() request: AuthenticatedRequest) {
    return this.tutorsService.getMyProfile(request.user);
  }

  @Post('me')
  createMyProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpsertTutorProfileDto,
  ) {
    return this.tutorsService.upsertMyProfile(request.user, dto);
  }

  @Patch('me')
  updateMyProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpsertTutorProfileDto,
  ) {
    return this.tutorsService.upsertMyProfile(request.user, dto);
  }

  @Post('me/submit-verification')
  submitVerification(@Req() request: AuthenticatedRequest) {
    return this.tutorsService.submitMyVerification(request.user);
  }

  @Get('me/availability')
  getMyAvailability(
    @Req() request: AuthenticatedRequest,
    @Query() query: MyTutorAvailabilityQueryDto,
  ) {
    return this.tutorsService.getMyAvailability(request.user, query.weekStart);
  }

  @Post('me/availability')
  createAvailabilitySlot(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateAvailabilitySlotDto,
  ) {
    return this.tutorsService.createAvailabilitySlot(request.user, dto);
  }

  @Delete('me/availability')
  deleteAvailabilitySlot(
    @Req() request: AuthenticatedRequest,
    @Body() dto: DeleteAvailabilitySlotDto,
  ) {
    return this.tutorsService.deleteAvailabilitySlot(request.user, dto.id);
  }

  @Get('me/documents')
  getMyDocuments(@Req() request: AuthenticatedRequest) {
    return this.tutorsService.getMyDocuments(request.user);
  }

  @Get('documents/:id/file')
  async downloadDocument(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ) {
    sendPrivateFile(
      response,
      await this.tutorsService.openDocument(request.user, id),
    );
  }

  @Post('me/avatar')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadAvatar(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file: MultipartFile,
  ) {
    return this.tutorsService.uploadAvatar(request.user, file);
  }

  @Post('documents/upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  uploadDocument(
    @Req() request: AuthenticatedRequest,
    @Body('type', new ParseEnumPipe(TutorDocumentType)) type: TutorDocumentType,
    @UploadedFile() file: MultipartFile,
  ) {
    return this.tutorsService.uploadDocument(request.user, type, file);
  }
}
