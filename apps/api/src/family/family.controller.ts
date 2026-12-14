import {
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
  Req,
  UseGuards,
} from '@nestjs/common';
import { InviteDirection } from '@prisma/client';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { SHARE_SCOPES } from '../access/access-policy';
import type { ShareScope } from '../access/access-policy';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { FamilyService } from './family.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

const RELATIONSHIPS = ['Cha', 'Mẹ', 'Người giám hộ', 'Người thân'];

class BirthDateDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate: string;
}

class InviteDto {
  @IsEmail()
  @MaxLength(200)
  email: string;

  @IsEnum(InviteDirection)
  direction: InviteDirection;

  @IsIn(RELATIONSHIPS)
  relationship: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(SHARE_SCOPES, { each: true })
  scopes?: ShareScope[];
}

class AcceptDto {
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(SHARE_SCOPES, { each: true })
  scopes?: ShareScope[];
}

class ShareDto {
  @IsArray()
  @ArrayUnique()
  @IsIn(SHARE_SCOPES, { each: true })
  scopes: ShareScope[];
}

class SupportDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  message: string;
}

@UseGuards(JwtAuthGuard)
@Controller('family')
export class FamilyController {
  constructor(private readonly family: FamilyService) {}

  @Get()
  overview(@Req() request: AuthenticatedRequest) {
    return this.family.overview(request.user);
  }

  @Put('birth-date')
  birthDate(@Req() request: AuthenticatedRequest, @Body() dto: BirthDateDto) {
    return this.family.setBirthDate(request.user, dto.birthDate);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('invites')
  invite(@Req() request: AuthenticatedRequest, @Body() dto: InviteDto) {
    return this.family.invite(request.user, dto);
  }

  @Post('invites/:id/accept')
  @HttpCode(200)
  accept(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcceptDto,
  ) {
    return this.family.accept(request.user, id, dto.scopes);
  }

  @Post('invites/:id/decline')
  @HttpCode(200)
  decline(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.family.decline(request.user, id);
  }

  @Delete('invites/:id')
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.family.cancel(request.user, id);
  }

  @Patch('links/:id')
  share(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareDto,
  ) {
    return this.family.share(request.user, id, dto.scopes);
  }

  @Delete('links/:id')
  revoke(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.family.revoke(request.user, id);
  }

  @Post('support')
  support(@Req() request: AuthenticatedRequest, @Body() dto: SupportDto) {
    return this.family.askSupport(request.user, dto.message);
  }
}
