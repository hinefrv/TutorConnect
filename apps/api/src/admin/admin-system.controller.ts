import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { AdminSystemService } from './admin-system.service';
import {
  AnnouncementDto,
  PlatformFeeDto,
  SystemEventQueryDto,
} from './dto/admin-system.dto';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/system')
export class AdminSystemController {
  constructor(private readonly system: AdminSystemService) {}

  @Get()
  overview() {
    return this.system.overview();
  }

  @Get('events')
  events(@Query() query: SystemEventQueryDto) {
    return this.system.events(query);
  }

  @Post('announcements')
  announce(@Req() request: AuthenticatedRequest, @Body() dto: AnnouncementDto) {
    return this.system.announce(request.user.id, dto);
  }

  @Get('platform-fee')
  platformFee() {
    return this.system.platformFee();
  }

  @Put('platform-fee')
  setPlatformFee(
    @Req() request: AuthenticatedRequest,
    @Body() dto: PlatformFeeDto,
  ) {
    return this.system.setPlatformFee(request.user.id, dto.percent);
  }
}
