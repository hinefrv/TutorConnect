"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import {
  AuthField,
  AuthHeading,
  AuthNotice,
  AuthResult,
  isCompleteCode,
  OtpInput,
  SignupSteps,
  SubmitButton,
} from "@/components/auth/auth-fields";
import {
  AUTH_CODE_NOTICE_KEYS,
  AuthCodeNotification,
  readAuthCodeNotice,
  saveAuthCodeNotice,
} from "@/components/auth/auth-code-notification";
import { resendVerification, verifyEmail } from "@/lib/api";
import { authMessage, EMAIL_PATTERN } from "@/lib/auth-messages";
import { safeNextPath } from "@/lib/home-route";
import { useHasMounted } from "@/lib/use-has-mounted";

const RESEND_WAIT = 30;

export default function VerifyEmailPage() {
  const router = useRouter();
  const params = useSearchParams();
  const hasMounted = useHasMounted();
  const fromLink = params.get("email") ?? "";
  const next = safeNextPath(params.get("next"));
  const [typedEmail, setTypedEmail] = useState("");
  const email = (fromLink || typedEmail).trim().toLowerCase();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [badCode, setBadCode] = useState(false);
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null);
  const [wait, setWait] = useState(0);
  const [done, setDone] = useState(false);

  const query = new URLSearchParams({ verified: "1", email });
  if (next) query.set("next", next);
  const loginHref = `/auth/login?${query}`;
  const devCode = hasMounted && email ? (readAuthCodeNotice(AUTH_CODE_NOTICE_KEYS.verification, email)?.code ?? "") : "";

  useEffect(() => {
    if (!wait) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => router.push(loginHref), 2500);
    return () => window.clearTimeout(timer);
  }, [done, loginHref, router]);

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBadCode(false);
    setBusy("verify");
    try {
      await verifyEmail({ email, token: code });
      window.sessionStorage.removeItem(AUTH_CODE_NOTICE_KEYS.verification);
      setDone(true);
    } catch (err) {
      setBadCode(err instanceof Error && /token/i.test(err.message));
      setError(authMessage(err, "Không xác thực được. Bạn thử lại."));
    } finally {
      setBusy(null);
    }
  }

  async function handleResend() {
    setError("");
    setMessage("");
    setBadCode(false);
    setBusy("resend");
    try {
      const result = (await resendVerification({ email })) as { message: string; verificationCode?: string };
      if (result.verificationCode) {
        saveAuthCodeNotice(AUTH_CODE_NOTICE_KEYS.verification, { code: result.verificationCode, email });
      }
      setCode("");
      setWait(RESEND_WAIT);
      setMessage(
        /already verified/i.test(result.message)
          ? "Email này đã được xác thực. Bạn có thể đăng nhập."
          : "Nếu email này đang chờ xác thực, mã mới đã được gửi.",
      );
    } catch (err) {
      setError(authMessage(err, "Không gửi lại được mã. Bạn thử lại sau."));
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <AuthResult action={{ href: loginHref, label: "Đăng nhập ngay" }} icon="mark_email_read" title="Đã xác thực email">
        Tài khoản đã sẵn sàng. Bạn sẽ được chuyển tới trang đăng nhập.
      </AuthResult>
    );
  }

  return (
    <>
      <SignupSteps current={1} tutor={next === "/tutor/onboarding"} />
      <AuthHeading title="Xác thực email">
        {fromLink ? (
          <>
            Nhập mã 6 chữ số đã gửi tới <strong className="text-[var(--on-surface)] [overflow-wrap:anywhere]">{fromLink}</strong>.
          </>
        ) : (
          "Nhập email đã đăng ký và mã 6 chữ số trong thư."
        )}
      </AuthHeading>

      <form className="flex flex-col gap-4" onSubmit={handleVerify}>
        {fromLink ? null : (
          <AuthField
            autoCapitalize="none"
            autoComplete="email"
            icon="mail"
            label="Email"
            onChange={(event) => setTypedEmail(event.target.value)}
            placeholder="ban@example.com"
            required
            type="email"
            value={typedEmail}
          />
        )}
        {devCode ? <AuthCodeNotification code={devCode} onUse={setCode} /> : null}
        <OtpInput
          autoFocus={Boolean(fromLink)}
          disabled={busy === "verify"}
          invalid={badCode}
          label="Mã xác thực"
          onChange={(value) => {
            setCode(value);
            setBadCode(false);
          }}
          value={code}
        />
        {message ? <AuthNotice tone="success">{message}</AuthNotice> : null}
        {error ? <AuthNotice>{error}</AuthNotice> : null}
        <SubmitButton busy={busy === "verify"} disabled={!isCompleteCode(code) || !EMAIL_PATTERN.test(email)} icon="verified">
          {busy === "verify" ? "Đang xác thực" : "Xác thực email"}
        </SubmitButton>
      </form>

      <p className="mt-5 text-center text-sm text-[var(--on-surface-variant)]">
        Chưa nhận được mã?{" "}
        <button
          className="min-h-9 font-semibold text-[var(--primary)] underline-offset-4 hover:underline disabled:text-[var(--on-surface-variant)] disabled:no-underline"
          disabled={busy !== null || wait > 0 || !EMAIL_PATTERN.test(email)}
          onClick={handleResend}
          type="button"
        >
          {wait > 0 ? `Gửi lại sau ${wait} giây` : busy === "resend" ? "Đang gửi…" : "Gửi lại mã"}
        </button>
      </p>
    </>
  );
}
