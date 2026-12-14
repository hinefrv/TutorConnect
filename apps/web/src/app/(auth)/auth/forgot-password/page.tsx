"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AuthField, AuthHeading, AuthNotice, AuthResult, SubmitButton } from "@/components/auth/auth-fields";
import { AUTH_CODE_NOTICE_KEYS, saveAuthCodeNotice } from "@/components/auth/auth-code-notification";
import { forgotPassword } from "@/lib/api";
import { authMessage, EMAIL_PATTERN } from "@/lib/auth-messages";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const emailError = submitted && !EMAIL_PATTERN.test(email.trim()) ? "Nhập địa chỉ email hợp lệ, ví dụ ban@example.com." : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError("");
    if (!EMAIL_PATTERN.test(email.trim())) return;
    setIsSubmitting(true);

    try {
      const result = await forgotPassword({ email: email.trim() });
      const normalizedEmail = email.trim().toLowerCase();
      if (result.resetCode) {
        saveAuthCodeNotice(AUTH_CODE_NOTICE_KEYS.passwordReset, { code: result.resetCode, email: normalizedEmail });
        router.push(`/auth/reset-password?email=${encodeURIComponent(normalizedEmail)}`);
        return;
      }
      setSentTo(normalizedEmail);
    } catch (err) {
      setError(authMessage(err, "Không gửi được mã. Bạn thử lại sau."));
      setIsSubmitting(false);
    }
  }

  if (sentTo) {
    return (
      <AuthResult
        action={{ href: `/auth/reset-password?email=${encodeURIComponent(sentTo)}`, label: "Nhập mã đặt lại" }}
        icon="forward_to_inbox"
        title="Kiểm tra hộp thư"
      >
        Nếu {sentTo} có tài khoản, mã đặt lại mật khẩu đã được gửi tới đó. Mã có hiệu lực trong 15 phút.
      </AuthResult>
    );
  }

  return (
    <>
      <AuthHeading title="Quên mật khẩu">Nhập email tài khoản, chúng tôi gửi cho bạn mã đặt lại mật khẩu.</AuthHeading>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
        <AuthField
          autoCapitalize="none"
          autoComplete="email"
          error={emailError}
          icon="mail"
          inputMode="email"
          label="Email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="ban@example.com"
          type="email"
          value={email}
        />
        {error ? <AuthNotice>{error}</AuthNotice> : null}
        <SubmitButton busy={isSubmitting} icon="send">
          {isSubmitting ? "Đang gửi mã" : "Gửi mã đặt lại"}
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-[var(--on-surface-variant)]">
        Nhớ ra mật khẩu?{" "}
        <Link className="font-semibold text-[var(--primary)] underline-offset-4 hover:underline" href="/auth/login">
          Quay lại đăng nhập
        </Link>
      </p>
    </>
  );
}
