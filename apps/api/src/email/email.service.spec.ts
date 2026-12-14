import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';

type SendPayload = {
  from: string;
  to: string;
  subject: string;
  html: string;
};

type SendResult = {
  data: { id: string } | null;
  error: { message: string } | null;
};

const sendMock = jest.fn<Promise<SendResult>, [SendPayload]>();

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: sendMock,
    },
  })),
}));

function makeConfig(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('EmailService', () => {
  beforeEach(() => {
    sendMock.mockReset();
  });

  it('prints OTP in dev mode without calling Resend', async () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
    const service = new EmailService(
      makeConfig({
        NODE_ENV: 'development',
        EMAIL_DEV_MODE: 'true',
      }),
    );

    await service.sendVerificationOtp({
      to: 'student@example.com',
      fullName: 'Nguyễn Văn Học',
      otp: '123456',
    });

    expect(sendMock).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('123456'));
    infoSpy.mockRestore();
  });

  it('sends Vietnamese TutorConnect verification OTP via Resend in production', async () => {
    sendMock.mockResolvedValue({ data: { id: 'email-1' }, error: null });
    const service = new EmailService(
      makeConfig({
        NODE_ENV: 'production',
        EMAIL_DEV_MODE: 'false',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'TutorConnect <no-reply@suachua.cv>',
      }),
    );

    await service.sendVerificationOtp({
      to: 'student@example.com',
      fullName: 'Trần <Minh>',
      otp: '654321',
    });

    expect(sendMock).toHaveBeenCalledTimes(1);
    const callArg = sendMock.mock.calls[0][0];
    expect(callArg.from).toBe('TutorConnect <no-reply@suachua.cv>');
    expect(callArg.to).toBe('student@example.com');
    expect(callArg.subject).toBe('Mã xác thực tài khoản TutorConnect');
    expect(callArg.html).toContain('654321');
    expect(callArg.html).toContain('Trần &lt;Minh&gt;');
  });

  it('sends password reset OTP via Resend', async () => {
    sendMock.mockResolvedValue({ data: { id: 'email-2' }, error: null });
    const service = new EmailService(
      makeConfig({
        NODE_ENV: 'production',
        EMAIL_DEV_MODE: 'false',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'TutorConnect <no-reply@suachua.cv>',
      }),
    );

    await service.sendPasswordResetOtp({
      to: 'student@example.com',
      fullName: 'Nguyễn Văn Học',
      otp: '998877',
    });

    expect(sendMock).toHaveBeenCalledTimes(1);
    const callArg = sendMock.mock.calls[0][0];
    expect(callArg.from).toBe('TutorConnect <no-reply@suachua.cv>');
    expect(callArg.to).toBe('student@example.com');
    expect(callArg.subject).toBe('Mã đặt lại mật khẩu TutorConnect');
    expect(callArg.html).toContain('998877');
  });

  it('throws ServiceUnavailableException when RESEND_API_KEY is missing outside dev mode', async () => {
    const service = new EmailService(
      makeConfig({
        NODE_ENV: 'production',
        EMAIL_DEV_MODE: 'false',
      }),
    );

    await expect(
      service.sendVerificationOtp({
        to: 'student@example.com',
        fullName: 'Test',
        otp: '111222',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
