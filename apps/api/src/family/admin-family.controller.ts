import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AdminAuditAction,
  InviteStatus,
  NotificationType,
  Prisma,
  SupportStatus,
  UserRole,
} from '@prisma/client';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { isMinor } from '../access/access-policy';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { readFamilyPolicy, writeFamilyPolicy } from './family-policy';
import { grant, revokeGrant } from './family.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

/** Every decision is written down with what it was based on. */
class ReasonDto {
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason: string;
}

class BirthDateDto extends ReasonDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate: string;
}

class PolicyDto {
  @IsOptional() @IsInt() @Min(1) @Max(30) invitationDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10) maxFollowers?: number;
  @IsOptional() @IsBoolean() verifyMinorLinks?: boolean;
  @IsOptional() @IsBoolean() followerRecordings?: boolean;
}

/**
 * An administrator verifies or removes links that people asked for. There is
 * deliberately no way to create one here.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/family')
export class AdminFamilyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async overview(@Req() request: AuthenticatedRequest) {
    const person = { select: { id: true, fullName: true, email: true } };
    const [links, invites, support, events, policy] = await Promise.all([
      this.prisma.accessGrant.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: {
          user: { select: { ...person.select, status: true } },
          learner: { include: { user: person, manager: person } },
        },
      }),
      this.prisma.familyInvite.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { inviter: person, guardian: person, learner: true },
      }),
      this.prisma.familySupportRequest.findMany({
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 100,
        include: {
          user: {
            select: {
              ...person.select,
              selfLearner: { select: { id: true, birthDate: true } },
            },
          },
        },
      }),
      this.prisma.familyEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { learner: { select: { fullName: true } } },
      }),
      readFamilyPolicy(this.prisma),
    ]);
    await this.audit(request.user, AdminAuditAction.FAMILY_VIEWED, null);

    const actorIds = events.flatMap((item) => [item.actorId, item.subjectId]);
    const actors = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: actorIds.filter((id): id is string => !!id) } },
          select: { id: true, fullName: true },
        })
      ).map((item) => [item.id, item.fullName]),
    );

    return {
      policy,
      links: links.map((link) => ({
        id: link.id,
        guardian: link.user,
        learnerName: link.learner.fullName,
        learnerEmail: link.learner.user?.email ?? null,
        minor: isMinor(link.learner.birthDate),
        relationship: link.relationship,
        scopes: link.scopes,
        verified: !!link.verifiedAt,
        createdAt: link.createdAt.toISOString(),
        revokedAt: link.revokedAt?.toISOString() ?? null,
      })),
      invites: invites.map((item) => ({
        id: item.id,
        direction: item.direction,
        status:
          item.status === InviteStatus.PENDING && item.expiresAt <= new Date()
            ? 'EXPIRED'
            : item.status,
        relationship: item.relationship,
        inviter: item.inviter.email,
        invitee: item.inviteeEmail,
        guardianName: item.guardian?.fullName ?? null,
        learnerName: item.learner?.fullName ?? null,
        birthDate: item.learner?.birthDate?.toISOString().slice(0, 10) ?? null,
        note: item.note,
        createdAt: item.createdAt.toISOString(),
      })),
      support: support.map((item) => ({
        id: item.id,
        from: item.user.email,
        fromName: item.user.fullName,
        learnerId: item.user.selfLearner?.id ?? null,
        birthDate:
          item.user.selfLearner?.birthDate?.toISOString().slice(0, 10) ?? null,
        message: item.message,
        status: item.status,
        resolution: item.resolution,
        createdAt: item.createdAt.toISOString(),
      })),
      events: events.map((item) => ({
        id: item.id,
        learnerName: item.learner.fullName,
        actor: actors.get(item.actorId) ?? null,
        subject: item.subjectId ? (actors.get(item.subjectId) ?? null) : null,
        action: item.action,
        detail: item.detail,
        at: item.createdAt.toISOString(),
      })),
    };
  }

  @Post('invites/:id/verify')
  @HttpCode(200)
  async verify(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const invite = await this.waiting(request.user, id);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.familyInvite.updateMany({
        where: { id, status: InviteStatus.AWAITING_VERIFICATION },
        data: { status: InviteStatus.ACCEPTED, note: dto.reason },
      });
      if (!count) throw new ConflictException('Lời mời không còn chờ.');
      await grant(tx, {
        learnerId: invite.learnerId!,
        userId: invite.guardianId!,
        relationship: invite.relationship,
        scopes: invite.scopes,
        verifiedById: request.user.id,
      });
      await tx.familyEvent.create({
        data: {
          learnerId: invite.learnerId!,
          actorId: request.user.id,
          subjectId: invite.guardianId,
          action: 'VERIFIED',
          detail: dto.reason,
        },
      });
    });
    await this.audit(request.user, AdminAuditAction.FAMILY_LINK_VERIFIED, id, {
      reason: dto.reason,
    });
    await this.tell(invite.guardianId!, 'Liên kết gia đình đã được xác minh');
    return { id };
  }

  @Post('invites/:id/reject')
  @HttpCode(200)
  async reject(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const invite = await this.waiting(request.user, id);
    await this.prisma.familyInvite.update({
      where: { id },
      data: { status: InviteStatus.REJECTED, note: dto.reason },
    });
    await this.audit(request.user, AdminAuditAction.FAMILY_LINK_REJECTED, id, {
      reason: dto.reason,
    });
    await this.tell(
      invite.guardianId!,
      'Liên kết gia đình không được xác minh',
    );
    return { id };
  }

  @Post('links/:id/revoke')
  @HttpCode(200)
  async revoke(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const link = await this.prisma.accessGrant.findFirst({
      where: { id, revokedAt: null },
    });
    if (!link) throw new NotFoundException('link not found');
    await revokeGrant(
      this.prisma,
      link,
      request.user.id,
      'REVOKED_BY_ADMIN',
      dto.reason,
    );
    await this.audit(request.user, AdminAuditAction.FAMILY_LINK_REVOKED, id, {
      reason: dto.reason,
    });
    await this.tell(link.userId, 'Một liên kết gia đình đã bị gỡ');
    return { id };
  }

  @Post('support/:id/resolve')
  @HttpCode(200)
  async resolve(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const item = await this.prisma.familySupportRequest.findUnique({
      where: { id },
    });
    if (!item) throw new NotFoundException('request not found');
    await this.prisma.familySupportRequest.update({
      where: { id },
      data: {
        status: SupportStatus.RESOLVED,
        resolution: dto.reason,
        handledById: request.user.id,
        resolvedAt: new Date(),
      },
    });
    await this.audit(
      request.user,
      AdminAuditAction.FAMILY_REQUEST_RESOLVED,
      id,
    );
    await this.tell(item.userId, 'Yêu cầu hỗ trợ của bạn đã được trả lời');
    return { id };
  }

  /** The learner cannot change it, so a mistake is corrected here. */
  @Patch('learners/:id/birth-date')
  async birthDate(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BirthDateDto,
  ) {
    const birthDate = new Date(`${dto.birthDate}T00:00:00Z`);
    if (Number.isNaN(birthDate.getTime()) || birthDate > new Date()) {
      throw new BadRequestException('Ngày sinh không hợp lệ.');
    }
    const learner = await this.prisma.learnerProfile.findUnique({
      where: { id },
    });
    if (!learner) throw new NotFoundException('learner not found');
    await this.prisma.learnerProfile.update({
      where: { id },
      data: { birthDate },
    });
    await this.audit(
      request.user,
      AdminAuditAction.LEARNER_BIRTHDATE_CORRECTED,
      id,
      { reason: dto.reason },
    );
    return { id };
  }

  @Patch('policy')
  async policy(@Req() request: AuthenticatedRequest, @Body() dto: PolicyDto) {
    const value = await writeFamilyPolicy(this.prisma, { ...dto });
    await this.audit(request.user, AdminAuditAction.SETTINGS_UPDATED, null, {
      ...dto,
    });
    return value;
  }

  private async waiting(actor: AuthenticatedUser, id: string) {
    const invite = await this.prisma.familyInvite.findUnique({
      where: { id },
      include: { learner: true },
    });
    if (!invite) throw new NotFoundException('invitation not found');
    if (invite.status !== InviteStatus.AWAITING_VERIFICATION) {
      throw new ConflictException(
        'Chỉ xác minh được liên kết mà hai bên đã đồng ý.',
      );
    }
    if (invite.guardianId === actor.id || invite.learner?.userId === actor.id) {
      throw new ForbiddenException('cannot verify your own link');
    }
    return invite;
  }

  private tell(userId: string, title: string) {
    return this.prisma.notification.create({
      data: {
        userId,
        type: NotificationType.FAMILY_UPDATE,
        title,
        body: 'Xem chi tiết trong trang Gia đình.',
        actionUrl: '/family',
      },
    });
  }

  private audit(
    actor: AuthenticatedUser,
    action: AdminAuditAction,
    resourceId: string | null,
    metadata?: Prisma.InputJsonValue,
  ) {
    return this.prisma.adminAuditLog.create({
      data: {
        actorId: actor.id,
        action,
        resourceType: 'family',
        resourceId,
        metadata,
      },
    });
  }
}
