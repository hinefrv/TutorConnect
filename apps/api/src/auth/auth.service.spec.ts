/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { UserRole, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import type { EmailService } from '../email/email.service';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
}));

const createdAt = new Date('2026-06-27T00:00:00.000Z');

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function createUser(overrides: Partial<any> = {}) {
  return {
    id: 'user-1',
    email: 'student@example.com',
    passwordHash: 'hashed-password',
    fullName: 'Student Tester',
    phone: null,
    avatarUrl: null,
    role: UserRole.STUDENT,
    status: UserStatus.PENDING_EMAIL_VERIFICATION,
    emailVerifiedAt: null,
    emailVerificationTokenHash: null,
    emailVerificationTokenExpiresAt: null,
    passwordResetTokenHash: null,
    passwordResetTokenExpiresAt: null,
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

function createService() {
  const prisma = {
    user: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const jwtService = {
    signAsync: jest.fn(),
    verifyAsync: jest.fn(),
  };
  const configService = {
    get: jest.fn(),
  };
  const emailService = {
    sendPasswordResetOtp: jest.fn(),
    sendVerificationOtp: jest.fn(),
  };

  return {
    configService,
    emailService,
    jwtService,
    prisma,
    service: new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      configService as unknown as ConfigService,
      emailService as unknown as EmailService,
    ),
  };
}

describe('AuthService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-password');
  });

  it('returns a verification code when registering a new user', async () => {
    const { emailService, prisma, service } = createService();
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockImplementation(({ data }) =>
      createUser({
        email: data.email,
        fullName: data.fullName,
        phone: data.phone ?? null,
        role: data.role,
        status: data.status,
        emailVerificationTokenHash: data.emailVerificationTokenHash,
        emailVerificationTokenExpiresAt: data.emailVerificationTokenExpiresAt,
      }),
    );

    const result = await service.register({
      email: ' Student@Example.com ',
      password: 'Password@123',
      fullName: ' Student Tester ',
      role: UserRole.STUDENT,
    });

    expect(result.verificationCode).toMatch(/^\d{6}$/);
    expect(result.user.email).toBe('student@example.com');
    expect(result.user.fullName).toBe('Student Tester');
    expect(emailService.sendVerificationOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        otp: result.verificationCode,
        to: 'student@example.com',
      }),
    );
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          emailVerificationTokenHash: hashToken(
            result.verificationCode as string,
          ),
        }),
      }),
    );
  });

  it('returns a new verification code for an existing pending user', async () => {
    const { emailService, prisma, service } = createService();
    const pendingUser = createUser({ id: 'pending-user' });
    prisma.user.findFirst.mockResolvedValue(pendingUser);
    prisma.user.update.mockImplementation(({ data }) =>
      createUser({
        ...pendingUser,
        emailVerificationTokenHash: data.emailVerificationTokenHash,
        emailVerificationTokenExpiresAt: data.emailVerificationTokenExpiresAt,
      }),
    );

    const result = await service.register({
      email: 'student@example.com',
      password: 'Password@123',
      fullName: 'Student Tester',
      role: UserRole.STUDENT,
    });

    expect(result.verificationCode).toMatch(/^\d{6}$/);
    expect(result.user.id).toBe('pending-user');
    expect(emailService.sendVerificationOtp).toHaveBeenCalledWith(
      expect.objectContaining({ otp: result.verificationCode }),
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pending-user' },
        data: expect.objectContaining({
          emailVerificationTokenHash: hashToken(
            result.verificationCode as string,
          ),
        }),
      }),
    );
  });

  it('keeps active duplicate emails as conflicts without returning a code', async () => {
    const { service, prisma } = createService();
    prisma.user.findFirst.mockResolvedValue(
      createUser({
        status: UserStatus.ACTIVE,
        emailVerifiedAt: createdAt,
      }),
    );

    await expect(
      service.register({
        email: 'student@example.com',
        password: 'Password@123',
        fullName: 'Student Tester',
        role: UserRole.STUDENT,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('verifies an email using the returned verification code', async () => {
    const { prisma, service } = createService();
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.user.create.mockImplementation(({ data }) =>
      createUser({
        email: data.email,
        fullName: data.fullName,
        role: data.role,
        status: data.status,
        emailVerificationTokenHash: data.emailVerificationTokenHash,
        emailVerificationTokenExpiresAt: data.emailVerificationTokenExpiresAt,
      }),
    );

    const registration = await service.register({
      email: 'student@example.com',
      password: 'Password@123',
      fullName: 'Student Tester',
      role: UserRole.STUDENT,
    });
    const verifiedUser = createUser({
      status: UserStatus.ACTIVE,
      emailVerifiedAt: createdAt,
      emailVerificationTokenHash: null,
      emailVerificationTokenExpiresAt: null,
    });
    prisma.user.findFirst.mockResolvedValueOnce(createUser());
    prisma.user.update.mockResolvedValue(verifiedUser);

    const result = await service.verifyEmail({
      email: 'student@example.com',
      token: registration.verificationCode as string,
    });

    expect(result.user.status).toBe(UserStatus.ACTIVE);
    expect(prisma.user.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          emailVerificationTokenHash: hashToken(
            registration.verificationCode as string,
          ),
        }),
      }),
    );
  });

  it('returns a reset code for an existing email and stores its hash', async () => {
    const { emailService, prisma, service } = createService();
    const user = createUser({
      status: UserStatus.ACTIVE,
      emailVerifiedAt: createdAt,
    });
    prisma.user.findFirst.mockResolvedValue(user);
    prisma.user.update.mockResolvedValue(user);

    const result = await service.forgotPassword({
      email: 'student@example.com',
    });

    expect(result.resetCode).toMatch(/^\d{6}$/);
    expect(emailService.sendPasswordResetOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        otp: result.resetCode,
        to: 'student@example.com',
      }),
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: user.id },
        data: expect.objectContaining({
          passwordResetTokenHash: hashToken(result.resetCode as string),
        }),
      }),
    );
  });

  it('does not return a reset code for an unknown email', async () => {
    const { emailService, prisma, service } = createService();
    prisma.user.findFirst.mockResolvedValue(null);

    const result = await service.forgotPassword({
      email: 'missing@example.com',
    });

    expect(result).toEqual({
      message: 'If the email exists, a reset code was sent.',
    });
    expect(emailService.sendPasswordResetOtp).not.toHaveBeenCalled();
  });

  it('hides verificationCode and resetCode in production mode', async () => {
    const { configService, emailService, prisma, service } = createService();
    configService.get.mockImplementation((key: string) =>
      key === 'NODE_ENV' ? 'production' : undefined,
    );
    const activeUser = createUser({
      status: UserStatus.ACTIVE,
      emailVerifiedAt: createdAt,
    });
    prisma.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(activeUser);
    prisma.user.create.mockImplementation(({ data }) =>
      createUser({
        email: data.email,
        fullName: data.fullName,
        role: data.role,
        status: data.status,
      }),
    );
    prisma.user.update.mockResolvedValue(activeUser);

    const registerResult = await service.register({
      email: 'prod@example.com',
      password: 'Password@123',
      fullName: 'Prod User',
      role: UserRole.STUDENT,
    });
    const forgotResult = await service.forgotPassword({
      email: 'student@example.com',
    });

    expect(registerResult).not.toHaveProperty('verificationCode');
    expect(forgotResult).not.toHaveProperty('resetCode');
    expect(emailService.sendVerificationOtp).toHaveBeenCalledTimes(1);
    expect(emailService.sendPasswordResetOtp).toHaveBeenCalledTimes(1);
  });

  it('blocks suspended users in JwtStrategy.validate', async () => {
    const strategy = new JwtStrategy(
      { get: jest.fn() } as unknown as ConfigService,
      {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'user-1',
            email: 'student@example.com',
            role: UserRole.STUDENT,
            status: UserStatus.SUSPENDED,
          }),
        },
      } as unknown as PrismaService,
    );

    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'student@example.com',
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
