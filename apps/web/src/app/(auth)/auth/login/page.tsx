"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { AuthField, AuthHeading, AuthNotice, PasswordField, SubmitButton } from "@/components/auth/auth-fields";
import { login } from "@/lib/api";
import { authMessage, EMAIL_PATTERN } from "@/lib/auth-messages";
import { saveTokens } from "@/lib/auth-storage";
import { homeRouteFor, safeNextPath } from "@/lib/home-route";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailError = submitted && !EMAIL_PATTERN.test(email.trim()) ? "Nhập địa chỉ email hợp lệ, ví dụ ban@example.com." : "";
  const passwordError = submitted && !password ? "Nhập mật khẩu của bạn." : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError("");
    setUnverified(false);
    if (!EMAIL_PATTERN.test(email.trim()) || !password) return;
    setIsSubmitting(true);

    try {
      const result = await login({ email: email.trim(), password });
      saveTokens(result);
      const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      router.push(next ?? (await homeRouteFor(result.user, result.accessToken)));
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setUnverified(/email verification required/i.test(raw));
      // A rule about the password's shape says no more than "wrong password" here.
      setError(/password must/i.test(raw) ? "Email hoặc mật khẩu không đúng." : authMessage(err, "Đăng nhập không thành công. Bạn thử lại."));
      setIsSubmitting(false);
    }
  }

  function verifyHref() {
    const query = new URLSearchParams({ email: email.trim().toLowerCase() });
    const next = safeNextPath(params.get("next"));
    if (next) query.set("next", next);
    return `/verify-email?${query}`;
  }

  return (
    <>
      <AuthHeading title="Đăng nhập">Dùng email đã đăng ký để vào tài khoản học viên, phụ huynh, gia sư hoặc quản trị.</AuthHeading>

      {params.get("verified") ? (
        <div className="mb-4">
          <AuthNotice tone="success">Email đã được xác thực. Bạn đăng nhập để tiếp tục.</AuthNotice>
        </div>
      ) : null}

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
        <PasswordField
          autoComplete="current-password"
          error={passwordError}
          label="Mật khẩu"
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Nhập mật khẩu"
          value={password}
        />
        <Link
          className="-mt-2 inline-flex min-h-8 items-center self-end text-sm font-semibold text-[var(--primary)] underline-offset-4 hover:underline"
          href="/auth/forgot-password"
        >
          Quên mật khẩu?
        </Link>

        {error ? (
          <AuthNotice>
            {error}{" "}
            {unverified ? (
              <Link className="font-bold underline" href={verifyHref()}>
                Xác thực email ngay
              </Link>
            ) : null}
          </AuthNotice>
        ) : null}

        <SubmitButton busy={isSubmitting}>{isSubmitting ? "Đang đăng nhập" : "Đăng nhập"}</SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm leading-6 text-[var(--on-surface-variant)]">
        Chưa có tài khoản?{" "}
        <Link className="font-semibold text-[var(--primary)] underline-offset-4 hover:underline" href="/register">
          Đăng ký học viên
        </Link>{" "}
        hoặc{" "}
        <Link className="font-semibold text-[var(--primary)] underline-offset-4 hover:underline" href="/register?role=TUTOR">
          trở thành gia sư
        </Link>
      </p>
    </>
  );
}
