import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InviteDirection,
  InviteStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { isMinor, ShareScope } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { readFamilyPolicy } from './family-policy';

const DAY = 86_400_000;
const OPEN_INVITES = [InviteStatus.PENDING, InviteStatus.AWAITING_VERIFICATION];
const MAX_OPEN_INVITES = 10;

/** The learner profiles an account speaks for: itself, or a child without one. */
const ownedBy = (userId: string): Prisma.LearnerProfileWhereInput => ({
  OR: [{ userId }, { managerId: userId, userId: null }],
});

const isOpen = (invite: { status: InviteStatus; expiresAt: Date }) =>
  invite.status === InviteStatus.AWAITING_VERIFICATION ||
  (invite.status === InviteStatus.PENDING && invite.expiresAt > new Date());

@Injectable()
export class FamilyService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(user: AuthenticatedUser) {
    const email = user.email.toLowerCase();
    const policy = await readFamilyPolicy(this.prisma);
    const [profile, owned, following, sent, received, support] =
      await Promise.all([
        this.prisma.learnerProfile.findUnique({ where: { userId: user.id } }),
        this.prisma.learnerProfile.findMany({
          where: ownedBy(user.id),
          include: {
            grants: {
              where: { revokedAt: null },
              include: { user: { select: { fullName: true, email: true } } },
            },
            events: { orderBy: { createdAt: 'desc' }, take: 30 },
          },
        }),
        this.prisma.accessGrant.findMany({
          where: { userId: user.id, revokedAt: null },
          include: { learner: true },
        }),
        this.prisma.familyInvite.findMany({
          where: { inviterId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        this.prisma.familyInvite.findMany({
          where: {
            inviteeEmail: email,
            status: InviteStatus.PENDING,
            expiresAt: { gt: new Date() },
          },
          include: {
            inviter: { select: { fullName: true, email: true } },
          },
        }),
        this.prisma.familySupportRequest.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
      ]);

    const actors = await this.names(
      owned.flatMap((item) =>
        item.events.flatMap((event) => [event.actorId, event.subjectId]),
      ),
    );
    const view = (invite: (typeof sent)[number]) => ({
      id: invite.id,
      direction: invite.direction,
      relationship: invite.relationship,
      scopes: invite.scopes,
      status:
        invite.status === InviteStatus.PENDING && invite.expiresAt <= new Date()
          ? 'EXPIRED'
          : invite.status,
      expiresAt: invite.expiresAt.toISOString(),
      createdAt: invite.createdAt.toISOString(),
    });

    return {
      me: {
        birthDate: profile?.birthDate?.toISOString().slice(0, 10) ?? null,
        minor: isMinor(profile?.birthDate ?? null),
      },
      followerRecordings: policy.followerRecordings,
      followers: owned.flatMap((learner) =>
        learner.grants.map((grant) => ({
          id: grant.id,
          learnerName: learner.fullName,
          name: grant.user.fullName,
          email: grant.user.email,
          relationship: grant.relationship,
          scopes: grant.scopes,
          verified: !!grant.verifiedAt,
          since: grant.createdAt.toISOString(),
          // A minor asks support to remove a guardian; an adult decides.
          removable: !(isMinor(learner.birthDate) && learner.userId),
        })),
      ),
      following: following.map((grant) => ({
        id: grant.id,
        learnerId: grant.learnerId,
        learnerName: grant.learner.fullName,
        relationship: grant.relationship,
        scopes: grant.scopes,
        verified: !!grant.verifiedAt,
        since: grant.createdAt.toISOString(),
      })),
      sent: sent.map((invite) => ({
        ...view(invite),
        email: invite.inviteeEmail,
      })),
      received: received.map((invite) => ({
        ...view(invite),
        fromName: invite.inviter.fullName,
        fromEmail: invite.inviter.email,
      })),
      history: owned
        .flatMap((learner) => learner.events)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 30)
        .map((event) => ({
          id: event.id,
          action: event.action,
          detail: event.detail,
          actor: actors.get(event.actorId) ?? null,
          subject: event.subjectId
            ? (actors.get(event.subjectId) ?? null)
            : null,
          at: event.createdAt.toISOString(),
        })),
      support: support.map((item) => ({
        id: item.id,
        message: item.message,
        status: item.status,
        resolution: item.resolution,
        createdAt: item.createdAt.toISOString(),
      })),
    };
  }

  /** Given once. A later change goes through an administrator. */
  async setBirthDate(user: AuthenticatedUser, value: string) {
    const birthDate = this.parseBirthDate(value);
    const profile = await this.ownProfile(user);
    const { count } = await this.prisma.learnerProfile.updateMany({
      where: { id: profile.id, birthDate: null },
      data: { birthDate },
    });
    if (!count) {
      throw new ConflictException(
        'Ngày sinh đã được khai báo. Cần sửa thì gửi yêu cầu hỗ trợ.',
      );
    }
    return this.overview(user);
  }

  async invite(
    user: AuthenticatedUser,
    input: {
      email: string;
      direction: InviteDirection;
      relationship: string;
      scopes?: ShareScope[];
    },
  ) {
    const email = input.email.trim().toLowerCase();
    if (email === user.email.toLowerCase()) {
      throw new BadRequestException('Không thể liên kết với chính mình.');
    }
    const policy = await readFamilyPolicy(this.prisma);
    const open = await this.prisma.familyInvite.findMany({
      where: { inviterId: user.id, status: { in: OPEN_INVITES } },
    });
    const live = open.filter(isOpen);
    if (live.length >= MAX_OPEN_INVITES) {
      throw new ConflictException('Bạn đang có quá nhiều lời mời chờ.');
    }
    if (
      live.some(
        (item) =>
          item.inviteeEmail === email && item.direction === input.direction,
      )
    ) {
      throw new ConflictException('Đã có lời mời đang chờ cho địa chỉ này.');
    }

    let learnerId: string | null = null;
    if (input.direction === InviteDirection.LEARNER_INVITES) {
      const profile = await this.ownProfile(user);
      this.requireBirthDate(profile.birthDate);
      await this.assertRoom(profile.id, policy.maxFollowers);
      learnerId = profile.id;
    }

    await this.prisma.familyInvite.create({
      data: {
        direction: input.direction,
        inviterId: user.id,
        inviteeEmail: email,
        learnerId,
        guardianId:
          input.direction === InviteDirection.GUARDIAN_REQUESTS
            ? user.id
            : null,
        relationship: input.relationship,
        // Only the learner's side decides what is shared.
        scopes:
          input.direction === InviteDirection.LEARNER_INVITES
            ? (input.scopes ?? [])
            : [],
        expiresAt: new Date(Date.now() + policy.invitationDays * DAY),
      },
    });
    // Whether the address has an account is never told to the sender.
    const invitee = await this.prisma.user.findUnique({ where: { email } });
    if (invitee) {
      await this.notify(invitee.id, 'Bạn có một lời mời liên kết gia đình');
    }
    return this.overview(user);
  }

  async accept(
    user: AuthenticatedUser,
    id: string,
    scopes: ShareScope[] | undefined,
  ) {
    const invite = await this.addressedTo(user, id);
    const policy = await readFamilyPolicy(this.prisma);
    const requested = invite.direction === InviteDirection.GUARDIAN_REQUESTS;

    const learner = requested
      ? await this.ownProfile(user)
      : await this.prisma.learnerProfile.findUniqueOrThrow({
          where: { id: invite.learnerId! },
        });
    const minor = this.requireBirthDate(learner.birthDate);
    await this.assertRoom(learner.id, policy.maxFollowers);
    const guardianId = requested ? invite.guardianId! : user.id;
    if (guardianId === learner.userId || guardianId === learner.managerId) {
      throw new ConflictException('Tài khoản này đã gắn với người học.');
    }

    const waits = minor && policy.verifyMinorLinks;
    const answered = {
      learnerId: learner.id,
      guardianId,
      scopes: requested ? (scopes ?? []) : invite.scopes,
      status: waits
        ? InviteStatus.AWAITING_VERIFICATION
        : InviteStatus.ACCEPTED,
      respondedAt: new Date(),
    };
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.familyInvite.updateMany({
        where: { id, status: InviteStatus.PENDING },
        data: answered,
      });
      if (!count) throw new ConflictException('Lời mời không còn hiệu lực.');
      await tx.familyEvent.create({
        data: {
          learnerId: learner.id,
          actorId: user.id,
          subjectId: guardianId,
          action: waits ? 'AGREED_AWAITING_VERIFICATION' : 'LINKED',
          detail: invite.relationship,
        },
      });
      if (!waits) {
        await grant(tx, {
          learnerId: learner.id,
          userId: guardianId,
          relationship: invite.relationship,
          scopes: answered.scopes,
        });
      }
    });
    await this.notify(
      invite.inviterId,
      waits
        ? 'Lời mời đã được chấp nhận, đang chờ quản trị viên xác minh'
        : 'Liên kết gia đình đã có hiệu lực',
    );
    return this.overview(user);
  }

  async decline(user: AuthenticatedUser, id: string) {
    const invite = await this.addressedTo(user, id);
    await this.prisma.familyInvite.updateMany({
      where: { id, status: InviteStatus.PENDING },
      data: { status: InviteStatus.DECLINED, respondedAt: new Date() },
    });
    await this.notify(invite.inviterId, 'Lời mời liên kết đã bị từ chối');
    return this.overview(user);
  }

  async cancel(user: AuthenticatedUser, id: string) {
    const { count } = await this.prisma.familyInvite.updateMany({
      where: { id, inviterId: user.id, status: { in: OPEN_INVITES } },
      data: { status: InviteStatus.CANCELLED },
    });
    if (!count) throw new NotFoundException('invitation not found');
    return this.overview(user);
  }

  /** The learner's side chooses what a follower sees. */
  async share(user: AuthenticatedUser, id: string, scopes: ShareScope[]) {
    const link = await this.link(id);
    if (!this.speaksFor(user.id, link.learner)) {
      throw new ForbiddenException('only the learner decides what is shared');
    }
    const narrows = link.scopes.some(
      (scope) => !scopes.includes(scope as ShareScope),
    );
    if (narrows && this.isProtected(link.learner)) {
      throw new ConflictException(
        'Người học chưa thành niên không tự thu hẹp quyền của người giám hộ. Bạn hãy gửi yêu cầu hỗ trợ.',
      );
    }
    await this.prisma.$transaction([
      this.prisma.accessGrant.update({ where: { id }, data: { scopes } }),
      this.prisma.familyEvent.create({
        data: {
          learnerId: link.learnerId,
          actorId: user.id,
          subjectId: link.userId,
          action: 'SHARING_CHANGED',
          detail: scopes.join(',') || 'chỉ lịch và nhật ký',
        },
      }),
    ]);
    return this.overview(user);
  }

  /** A follower may always leave; a learner may remove, unless protected. */
  async revoke(user: AuthenticatedUser, id: string) {
    const link = await this.link(id);
    const leaving = link.userId === user.id;
    if (!leaving) {
      if (!this.speaksFor(user.id, link.learner)) {
        throw new NotFoundException('link not found');
      }
      if (this.isProtected(link.learner)) {
        throw new ConflictException(
          'Người học chưa thành niên không tự gỡ người giám hộ. Bạn hãy gửi yêu cầu hỗ trợ.',
        );
      }
    }
    await revokeGrant(this.prisma, link, user.id, leaving ? 'LEFT' : 'REVOKED');
    await this.notify(
      leaving ? (link.learner.userId ?? link.learner.managerId) : link.userId,
      'Một liên kết gia đình đã được gỡ',
    );
    return this.overview(user);
  }

  async askSupport(user: AuthenticatedUser, message: string) {
    const open = await this.prisma.familySupportRequest.count({
      where: { userId: user.id, status: 'OPEN' },
    });
    if (open >= 3) {
      throw new ConflictException('Bạn đang có yêu cầu chờ xử lý.');
    }
    await this.prisma.familySupportRequest.create({
      data: { userId: user.id, message: message.trim() },
    });
    return this.overview(user);
  }

  private async link(id: string) {
    const link = await this.prisma.accessGrant.findFirst({
      where: { id, revokedAt: null },
      include: { learner: true },
    });
    if (!link) throw new NotFoundException('link not found');
    return link;
  }

  private speaksFor(
    userId: string,
    learner: { userId: string | null; managerId: string },
  ) {
    return (
      learner.userId === userId ||
      (learner.userId === null && learner.managerId === userId)
    );
  }

  private isProtected(learner: {
    userId: string | null;
    birthDate: Date | null;
  }) {
    return !!learner.userId && !!isMinor(learner.birthDate);
  }

  private async addressedTo(user: AuthenticatedUser, id: string) {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    const invite = await this.prisma.familyInvite.findUnique({
      where: { id },
    });
    // The same answer for "not yours" and "no such thing".
    if (
      !invite ||
      invite.inviteeEmail !== account.email.toLowerCase() ||
      !account.emailVerifiedAt
    ) {
      throw new NotFoundException('invitation not found');
    }
    if (invite.status !== InviteStatus.PENDING || !isOpen(invite)) {
      throw new ConflictException('Lời mời không còn hiệu lực.');
    }
    return invite;
  }

  private async ownProfile(user: AuthenticatedUser) {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    return this.prisma.learnerProfile.upsert({
      where: { userId: user.id },
      create: {
        managerId: user.id,
        userId: user.id,
        fullName: account.fullName,
      },
      update: {},
    });
  }

  private requireBirthDate(birthDate: Date | null) {
    const minor = isMinor(birthDate);
    if (minor === null) {
      throw new ConflictException(
        'Người học cần khai báo ngày sinh trước khi liên kết.',
      );
    }
    return minor;
  }

  private parseBirthDate(value: string) {
    const date = new Date(`${value}T00:00:00Z`);
    const years = (Date.now() - date.getTime()) / (365.25 * DAY);
    if (Number.isNaN(years) || years < 3 || years > 100) {
      throw new BadRequestException('Ngày sinh không hợp lệ.');
    }
    return date;
  }

  private async assertRoom(learnerId: string, max: number) {
    const count = await this.prisma.accessGrant.count({
      where: { learnerId, revokedAt: null },
    });
    if (count >= max) {
      throw new ConflictException('Đã đủ số người theo dõi cho phép.');
    }
  }

  private async names(ids: Array<string | null>) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids.filter((id): id is string => !!id) } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((item) => [item.id, item.fullName]));
  }

  private notify(userId: string, title: string) {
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
}

export async function grant(
  tx: Prisma.TransactionClient,
  input: {
    learnerId: string;
    userId: string;
    relationship: string;
    scopes: string[];
    verifiedById?: string;
  },
) {
  const data = {
    level: 'VIEW' as const,
    relationship: input.relationship,
    scopes: input.scopes,
    revokedAt: null,
    verifiedById: input.verifiedById ?? null,
    verifiedAt: input.verifiedById ? new Date() : null,
  };
  const key = { learnerId: input.learnerId, userId: input.userId };
  await tx.accessGrant.upsert({
    where: { learnerId_userId: key },
    create: { ...key, ...data },
    update: { ...data, createdAt: new Date() },
  });
}

/** Takes effect on the very next request: access is read from the grant. */
export async function revokeGrant(
  prisma: PrismaService,
  link: { id: string; learnerId: string; userId: string },
  actorId: string,
  action: string,
  detail?: string,
) {
  await prisma.$transaction([
    prisma.accessGrant.update({
      where: { id: link.id },
      data: { revokedAt: new Date() },
    }),
    prisma.familyInvite.updateMany({
      where: {
        learnerId: link.learnerId,
        guardianId: link.userId,
        status: InviteStatus.AWAITING_VERIFICATION,
      },
      data: { status: InviteStatus.CANCELLED },
    }),
    prisma.familyEvent.create({
      data: {
        learnerId: link.learnerId,
        actorId,
        subjectId: link.userId,
        action,
        detail,
      },
    }),
  ]);
}
