import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

const EMAIL_SEND_TIMEOUT_MS = 10000;

@Injectable()
export class EmailService {
  private readonly resend: Resend | null;
  private readonly emailDevMode: boolean;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>('RESEND_API_KEY');
    this.resend = apiKey ? new Resend(apiKey) : null;
    this.emailDevMode =
      this.configService.get<string>('EMAIL_DEV_MODE') === 'true';
  }

  async sendVerificationOtp(params: {
    to: string;
    fullName: string;
    otp: string;
  }) {
    if (this.shouldPrintOtpInDev()) {
      this.printDevOtp('Email verification', params);
      return;
    }

    if (!this.resend) {
      throw new ServiceUnavailableException('email provider is not configured');
    }

    const from =
      this.configService.get<string>('EMAIL_FROM') ??
      'TutorConnect <onboarding@resend.dev>';
    const { error } = await this.withTimeout(
      this.resend.emails.send({
        from,
        to: params.to,
        subject: 'Mã xác thực tài khoản TutorConnect',
        html: this.renderVerificationOtpEmail(params.fullName, params.otp),
      }),
      EMAIL_SEND_TIMEOUT_MS,
    );

    if (error) {
      throw new ServiceUnavailableException(
        `email provider rejected the request: ${error.message}`,
      );
    }
  }

  async sendPasswordResetOtp(params: {
    to: string;
    fullName: string;
    otp: string;
  }) {
    if (this.shouldPrintOtpInDev()) {
      this.printDevOtp('Password reset', params);
      return;
    }

    if (!this.resend) {
      throw new ServiceUnavailableException('email provider is not configured');
    }

    const from =
      this.configService.get<string>('EMAIL_FROM') ??
      'TutorConnect <onboarding@resend.dev>';
    const { error } = await this.withTimeout(
      this.resend.emails.send({
        from,
        to: params.to,
        subject: 'Mã đặt lại mật khẩu TutorConnect',
        html: this.renderPasswordResetOtpEmail(params.fullName, params.otp),
      }),
      EMAIL_SEND_TIMEOUT_MS,
    );

    if (error) {
      throw new ServiceUnavailableException(
        `email provider rejected the request: ${error.message}`,
      );
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
    let timeout: NodeJS.Timeout | undefined;

    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('email provider request timed out')),
            timeoutMs,
          );
        }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      throw new ServiceUnavailableException(message);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  private renderVerificationOtpEmail(fullName: string, otp: string) {
    return this.renderOtpLayout({
      title: 'Xác thực email tài khoản TutorConnect',
      greeting: `Xin chào ${this.escapeHtml(fullName)},`,
      intro:
        'Cảm ơn bạn đã đăng ký tài khoản TutorConnect. Vui lòng nhập mã xác thực gồm 6 chữ số bên dưới để kích hoạt tài khoản:',
      otp,
      expiryNote: 'Mã xác thực có hiệu lực trong 10 phút.',
      footerNote:
        'Nếu bạn không thực hiện đăng ký này, vui lòng bỏ qua email và không chia sẻ mã cho bất kỳ ai.',
    });
  }

  private renderPasswordResetOtpEmail(fullName: string, otp: string) {
    return this.renderOtpLayout({
      title: 'Đặt lại mật khẩu TutorConnect',
      greeting: `Xin chào ${this.escapeHtml(fullName)},`,
      intro:
        'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Sử dụng mã xác thực dưới đây để tiếp tục:',
      otp,
      expiryNote: 'Mã đặt lại mật khẩu có hiệu lực trong 15 phút.',
      footerNote:
        'Nếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này — mật khẩu hiện tại của bạn vẫn an toàn.',
    });
  }

  private renderOtpLayout(params: {
    title: string;
    greeting: string;
    intro: string;
    otp: string;
    expiryNote: string;
    footerNote: string;
  }) {
    return `
      <div style="background:#faf8f5;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#18181b;">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d6;border-radius:16px;padding:32px;">
          <div style="font-size:18px;font-weight:700;color:#1b4332;letter-spacing:-0.01em;margin-bottom:20px;">
            TutorConnect
          </div>
          <h1 style="font-size:20px;line-height:1.35;margin:0 0 16px;color:#18181b;">${params.title}</h1>
          <p style="font-size:15px;line-height:1.6;margin:0 0 12px;color:#3f3f46;">${params.greeting}</p>
          <p style="font-size:15px;line-height:1.6;margin:0 0 24px;color:#3f3f46;">${params.intro}</p>
          <div style="background:#ebf3ec;border:1px solid #c5dcc9;border-radius:12px;padding:20px;text-align:center;margin:0 0 24px;">
            <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#1b4332;font-family:'Courier New',monospace;">${this.escapeHtml(params.otp)}</span>
          </div>
          <p style="font-size:14px;line-height:1.6;margin:0 0 12px;color:#57534e;">${params.expiryNote}</p>
          <p style="font-size:13px;line-height:1.6;margin:20px 0 0;padding-top:16px;border-top:1px solid #e6e1d6;color:#78716c;">${params.footerNote}</p>
        </div>
      </div>
    `;
  }

  private escapeHtml(value: string) {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  private shouldPrintOtpInDev() {
    return (
      this.emailDevMode &&
      this.configService.get<string>('NODE_ENV') !== 'production'
    );
  }

  private printDevOtp(
    purpose: string,
    params: {
      to: string;
      fullName: string;
      otp: string;
    },
  ) {
    console.info(
      `[DEV EMAIL OTP] ${purpose} for ${params.to} (${params.fullName}): ${params.otp}`,
    );
  }
}
