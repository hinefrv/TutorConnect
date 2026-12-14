"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import {
  AuthField,
  AuthHeading,
  AuthNotice,
  PasswordField,
  PasswordStrength,
  SignupSteps,
  SubmitButton,
} from "@/components/auth/auth-fields";
import { AUTH_CODE_NOTICE_KEYS, saveAuthCodeNotice } from "@/components/auth/auth-code-notification";
import { Icon } from "@/components/ui";
import { register } from "@/lib/api";
import { authMessage, EMAIL_PATTERN, isStrongPassword } from "@/lib/auth-messages";

const roleOptions = [
  { value: "STUDENT", icon: "school", label: "Học viên / phụ huynh", description: "Tìm gia sư, đặt lịch và theo dõi việc học." },
  { value: "TUTOR", icon: "workspace_premium", label: "Gia sư", description: "Tạo hồ sơ, nhận lớp và quản lý lịch dạy." },
] as const;

export default function RegisterPage() {
  const router = useRouter();
  // The role lives in the address (/register?role=TUTOR), so it can be linked to and survives a reload.
  const role = useSearchParams().get("role") === "TUTOR" ? "TUTOR" : "STUDENT";
  const tutor = role === "TUTOR";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [emailTaken, setEmailTaken] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const invalid = {
    fullName: fullName.trim().length < 2 || fullName.trim().length > 120,
    email: !EMAIL_PATTERN.test(email.trim()),
    password: !isStrongPassword(password),
    accepted: !accepted,
  };
  // A field complains once it has been left with something in it, or once the form was sent.
  const show = (field: keyof typeof invalid) => invalid[field] && (submitted || Boolean(touched[field]));
  const blur = (field: string, value: string) => () => setTouched((current) => ({ ...current, [field]: value !== "" }));

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError("");
    setEmailTaken(false);
    if (Object.values(invalid).some(Boolean)) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus());
      return;
    }
    setIsSubmitting(true);

    try {
      const result = await register({ email: email.trim(), password, fullName: fullName.trim(), role });
      const normalizedEmail = email.trim().toLowerCase();
      // New members stay in the marketplace; the workspace opens with the first booking.
      const next = tutor ? "/tutor/onboarding" : "/";
      saveAuthCodeNotice(AUTH_CODE_NOTICE_KEYS.verification, { code: result.verificationCode, email: normalizedEmail });
      router.push(`/verify-email?email=${encodeURIComponent(normalizedEmail)}&next=${encodeURIComponent(next)}`);
    } catch (err) {
      setEmailTaken(err instanceof Error && /email already exists/i.test(err.message));
      setError(authMessage(err, "Không tạo được tài khoản. Bạn kiểm tra thông tin rồi thử lại."));
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <SignupSteps current={0} tutor={tutor} />
      <AuthHeading title={tutor ? "Đăng ký làm gia sư" : "Tạo tài khoản"}>
        {tutor ? "Tạo tài khoản trước, sau đó hoàn thiện hồ sơ để được xét duyệt." : "Đăng ký miễn phí. Học phí chỉ phát sinh khi bạn đặt lịch học."}
      </AuthHeading>

      <form className="flex flex-col gap-4" noValidate onSubmit={handleRegister}>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Bạn dùng TutorConnect với vai trò nào?</legend>
          <div className="grid grid-cols-2 gap-3">
            {roleOptions.map((option) => (
              <label className="cursor-pointer" key={option.value}>
                <input
                  checked={role === option.value}
                  className="peer sr-only"
                  name="role"
                  onChange={() => window.history.replaceState(null, "", option.value === "TUTOR" ? "/register?role=TUTOR" : "/register")}
                  type="radio"
                  value={option.value}
                />
                <span className="auth-choice flex h-full flex-col gap-2 rounded-[18px] border border-[var(--surface-container-highest)] bg-white p-3.5 peer-checked:border-[var(--primary)] peer-checked:bg-[var(--primary-fixed)] peer-checked:shadow-[0_0_0_1px_var(--primary)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)]">
                  <span className="flex items-center justify-between">
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--surface-container)] text-[var(--primary)]">
                      <Icon name={option.icon} />
                    </span>
                    <Icon
                      className={`!text-[22px] text-[var(--primary)] transition ${role === option.value ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
                      fill
                      name="check_circle"
                    />
                  </span>
                  <span className="text-sm font-semibold leading-5">{option.label}</span>
                  <span className="hidden text-[13px] leading-5 text-[var(--on-surface-variant)] sm:block">{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <AuthField
          autoComplete="name"
          error={show("fullName") ? "Họ và tên cần từ 2 đến 120 ký tự." : ""}
          icon="person"
          label="Họ và tên"
          onBlur={blur("fullName", fullName)}
          onChange={(event) => setFullName(event.target.value)}
          placeholder="Nguyễn Minh Anh"
          value={fullName}
        />
        <AuthField
          autoCapitalize="none"
          autoComplete="email"
          error={show("email") ? "Nhập địa chỉ email hợp lệ, ví dụ ban@example.com." : ""}
          icon="mail"
          inputMode="email"
          label="Email"
          onBlur={blur("email", email)}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="ban@example.com"
          type="email"
          value={email}
        />
        <div className="flex flex-col gap-2.5">
          <PasswordField
            autoComplete="new-password"
            error={show("password") ? "Mật khẩu chưa đạt đủ các yêu cầu bên dưới." : ""}
            label="Mật khẩu"
            onBlur={blur("password", password)}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Tạo mật khẩu"
            value={password}
          />
          <PasswordStrength value={password} />
        </div>

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-[var(--on-surface-variant)]">
            <input
              aria-invalid={show("accepted")}
              checked={accepted}
              className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--primary)]"
              onChange={(event) => setAccepted(event.target.checked)}
              type="checkbox"
            />
            <span>
              Tôi đã đọc và đồng ý với{" "}
              <Link className="font-semibold text-[var(--primary)] underline" href="/privacy" target="_blank">
                chính sách quyền riêng tư và ghi âm
              </Link>
              .
            </span>
          </label>
          {show("accepted") ? <p className="mt-1.5 text-[13px] font-medium text-[var(--error)]">Bạn cần đồng ý để tạo tài khoản.</p> : null}
        </div>

        {error ? (
          <AuthNotice>
            {error}{" "}
            {emailTaken ? (
              <>
                <Link className="font-bold underline" href={`/auth/login?email=${encodeURIComponent(email.trim())}`}>
                  Đăng nhập
                </Link>{" "}
                hoặc{" "}
                <Link className="font-bold underline" href="/auth/forgot-password">
                  lấy lại mật khẩu
                </Link>
                .
              </>
            ) : null}
          </AuthNotice>
        ) : null}

        <SubmitButton busy={isSubmitting}>{isSubmitting ? "Đang tạo tài khoản" : tutor ? "Đăng ký làm gia sư" : "Tạo tài khoản"}</SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-[var(--on-surface-variant)]">
        Đã có tài khoản?{" "}
        <Link className="font-semibold text-[var(--primary)] underline-offset-4 hover:underline" href="/auth/login">
          Đăng nhập
        </Link>
      </p>
    </>
  );
}
