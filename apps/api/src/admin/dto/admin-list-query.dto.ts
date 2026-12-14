import {
  AdminAuditAction,
  BookingStatus,
  PaymentStatus,
  PayoutStatus,
  UserRole,
  UserStatus,
  WithdrawalStatus,
} from '@prisma/client';
import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';

/** Business groups an administrator filters by, on top of the account role. */
export const SEGMENTS = [
  'PARENT',
  'MEMBER',
  'ENROLLING',
  'STUDENT',
  'ALUMNI',
] as const;

export class UserListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  @IsIn(SEGMENTS)
  segment?: (typeof SEGMENTS)[number];
}

export class BookingListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;
}

export class PaymentListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;

  @IsOptional()
  @IsEnum(PayoutStatus)
  payoutStatus?: PayoutStatus;
}

export class WithdrawalListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(WithdrawalStatus)
  status?: WithdrawalStatus;
}

export class AuditListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(AdminAuditAction)
  action?: AdminAuditAction;

  @IsOptional()
  @IsIn(['true', 'false'])
  changesOnly?: string;
}
