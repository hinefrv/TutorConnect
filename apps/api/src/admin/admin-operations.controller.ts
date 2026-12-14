import {
  Body,
  Controller,
  Get,
  ParseUUIDPipe,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { UserRole } from '@prisma/client';
import {
  AuditListQueryDto,
  BookingListQueryDto,
  PaymentListQueryDto,
  UserListQueryDto,
  WithdrawalListQueryDto,
} from './dto/admin-list-query.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { BookingsService } from '../bookings/bookings.service';
import { AdminOperationsService } from './admin-operations.service';
import { AdminCancelBookingDto } from './dto/admin-cancel-booking.dto';
import { AdminRefundPaymentDto } from './dto/admin-refund-payment.dto';
import { RejectWithdrawalDto } from './dto/reject-withdrawal.dto';
import { SuspendUserDto } from './dto/suspend-user.dto';

type AuthenticatedRequest = Request & {
  user: AuthenticatedUser;
};

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin')
export class AdminOperationsController {
  constructor(
    private readonly adminOperationsService: AdminOperationsService,
    private readonly bookingsService: BookingsService,
  ) {}

  @Get('enrollments')
  listEnrollments(@Req() request: AuthenticatedRequest) {
    return this.adminOperationsService.listEnrollments(request.user);
  }

  @Patch('bookings/:id/cancel')
  cancelBooking(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminCancelBookingDto,
  ) {
    return this.bookingsService.cancelAsAdmin(request.user, id, dto.reason);
  }

  @Get('bookings')
  listBookings(
    @Req() request: AuthenticatedRequest,
    @Query() query: BookingListQueryDto,
  ) {
    return this.adminOperationsService.listBookings(request.user, query);
  }

  @Get('bookings/:id')
  getBooking(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.adminOperationsService.getBooking(request.user, id);
  }

  @Get('summary')
  getSummary(@Req() request: AuthenticatedRequest) {
    return this.adminOperationsService.getSummary(request.user);
  }

  @Get('users')
  listUsers(
    @Req() request: AuthenticatedRequest,
    @Query() query: UserListQueryDto,
  ) {
    return this.adminOperationsService.listUsers(request.user, query);
  }

  @Patch('users/:id/suspend')
  suspendUser(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SuspendUserDto,
  ) {
    return this.adminOperationsService.suspendUser(
      request.user,
      id,
      dto.reason,
    );
  }

  @Patch('users/:id/unsuspend')
  unsuspendUser(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.adminOperationsService.unsuspendUser(request.user, id);
  }

  @Get('payments')
  listPayments(
    @Req() request: AuthenticatedRequest,
    @Query() query: PaymentListQueryDto,
  ) {
    return this.adminOperationsService.listPayments(request.user, query);
  }

  @Get('audit-logs')
  listAuditLogs(@Query() query: AuditListQueryDto) {
    return this.adminOperationsService.listAuditLogs(query);
  }

  @Patch('payments/:id/refund')
  refundPayment(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: AdminRefundPaymentDto,
  ) {
    return this.adminOperationsService.refundPayment(
      request.user,
      id,
      dto.reason,
    );
  }

  @Get('withdrawals')
  listWithdrawals(@Query() query: WithdrawalListQueryDto) {
    return this.adminOperationsService.listWithdrawals(query);
  }

  @Patch('withdrawals/:id/processing')
  markWithdrawalProcessing(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.adminOperationsService.markWithdrawalProcessing(
      request.user,
      id,
    );
  }

  @Patch('withdrawals/:id/paid')
  markWithdrawalPaid(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.adminOperationsService.markWithdrawalPaid(request.user, id);
  }

  @Patch('withdrawals/:id/reject')
  rejectWithdrawal(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: RejectWithdrawalDto,
  ) {
    return this.adminOperationsService.rejectWithdrawal(
      request.user,
      id,
      dto.reason,
    );
  }
}
