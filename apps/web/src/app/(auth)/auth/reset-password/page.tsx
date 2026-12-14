"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import {
  AuthField,
  AuthHeading,
  AuthNotice,
  AuthResult,
  isCompleteCode,
  OtpInput,
  PasswordField,
  PasswordStrength,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AUTH_CODE_NOTICE_KEYS, AuthCodeNotification, readAuthCodeNotice } from "@/components/auth/auth-code-notification";
import { resetPassword } from "@/lib/api";
import { authMessage, EMAIL_PATTERN, isStrongPassword } from "@/lib/auth-messages";
import { useHasMounted } from "@/lib/use-has-mounted";

export default function ResetPasswordPage() {
  const hasMounted = useHasMounted();
  const fromLink = useSearchParams().get("email") ?? "";
  const [email, setEmail] = useState(fromLink);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [badCode, setBadCode] = useState(false);
  const [done, setDone] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const devCode =
    hasMounted && email ? (readAuthCodeNotice(AUTH_CODE_NOTICE_KEYS.passwordReset, email.trim().toLowerCase())?.code ?? "") : "";

  const invalid = {
    email: !EMAIL_PATTERN.test(email.trim()),
    code: !isCompleteCode(code),
    password: !isStrongPassword(password),
    confirm: confirm !== password,
  };
  // Complain about a mismatch once enough has been typed to compare.
  const confirmError =
    invalid.confirm && (submitted || (confirm !== "" && confirm.length >= password.length)) ? "Hai mật khẩu chưa giống nhau." : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError("");
    setBadCode(false);
    if (Object.values(invalid).some(Boolean)) {
      setBadCode(invalid.code);
      return;
    }
    setIsSubmitting(true);

    try {
      await resetPassword({ email: email.trim(), token: code, password });
      window.sessionStorage.removeItem(AUTH_CODE_NOTICE_KEYS.passwordReset);
      setDone(true);
    } catch (err) {
      setBadCode(err instanceof Error && /token/i.test(err.message));
      setError(authMessage(err, "Không đặt lại được mật khẩu. Bạn thử lại."));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (done) {
    return (
      <AuthResult action={{ href: `/auth/login?email=${encodeURIComponent(email.trim())}`, label: "Đăng nhập" }} icon="lock_open" title="Đã đổi mật khẩu">
        Bạn đăng nhập bằng mật khẩu mới. Các phiên đăng nhập cũ đã bị thu hồi.
      </AuthResult>
    );
  }

  return (
    <>
      <AuthHeading title="Đặt lại mật khẩu">Nhập mã trong email và chọn mật khẩu mới.</AuthHeading>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
        <AuthField
          autoCapitalize="none"
          autoComplete="email"
          error={submitted && invalid.email ? "Nhập địa chỉ email hợp lệ." : ""}
          icon="mail"
          inputMode="email"
          label="Email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="ban@example.com"
          type="email"
          value={email}
        />
        {devCode ? <AuthCodeNotification code={devCode} onUse={setCode} /> : null}
        <div>
          <OtpInput
            autoFocus={Boolean(fromLink)}
            invalid={badCode}
            label="Mã đặt lại"
            onChange={(value) => {
              setCode(value);
              setBadCode(false);
            }}
            value={code}
          />
          {submitted && invalid.code ? <p className="mt-1.5 text-[13px] font-medium text-[var(--error)]">Nhập đủ 6 chữ số trong email.</p> : null}
        </div>
        <div className="flex flex-col gap-2.5">
          <PasswordField
            autoComplete="new-password"
            error={submitted && invalid.password ? "Mật khẩu chưa đạt đủ các yêu cầu bên dưới." : ""}
            label="Mật khẩu mới"
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Tạo mật khẩu mới"
            value={password}
          />
          <PasswordStrength value={password} />
        </div>
        <PasswordField
          autoComplete="new-password"
          error={confirmError}
          label="Nhập lại mật khẩu mới"
          onChange={(event) => setConfirm(event.target.value)}
          placeholder="Nhập lại để chắc chắn"
          value={confirm}
        />
        {error ? <AuthNotice>{error}</AuthNotice> : null}
        <SubmitButton busy={isSubmitting} icon="lock_reset">
          {isSubmitting ? "Đang cập nhật" : "Đặt lại mật khẩu"}
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-[var(--on-surface-variant)]">
        Chưa có mã?{" "}
        <Link className="font-semibold text-[var(--primary)] underline-offset-4 hover:underline" href="/auth/forgot-password">
          Gửi mã đặt lại
        </Link>
      </p>
    </>
  );
}
