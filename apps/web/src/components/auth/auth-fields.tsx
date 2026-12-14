"use client";

import Link from "next/link";
import { useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui";
import { PASSWORD_RULES } from "@/lib/auth-messages";

export function AuthHeading({ children, title }: { children?: ReactNode; title: string }) {
  return (
    <header className="mb-6">
      <h1 className="font-headline text-[clamp(1.75rem,3vw,2.25rem)] font-semibold leading-tight tracking-[-0.02em]">{title}</h1>
      {children ? <p className="mt-2 text-[15px] leading-7 text-[var(--on-surface-variant)]">{children}</p> : null}
    </header>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  error?: string;
  icon: string;
  label: string;
  trailing?: ReactNode;
};

export function AuthField({ error, icon, label, trailing, ...props }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <div className="auth-input" data-invalid={Boolean(error)}>
        <Icon className="!text-[21px]" name={icon} />
        <input aria-describedby={error ? `${id}-error` : undefined} aria-invalid={Boolean(error)} id={id} {...props} />
        {trailing}
      </div>
      {error ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium leading-5 text-[var(--error)]" id={`${id}-error`}>
          <Icon className="!text-[17px]" name="error" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "icon" | "trailing" | "type">) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const watchCapsLock = (event: KeyboardEvent<HTMLInputElement>) => setCapsLock(event.getModifierState?.("CapsLock") ?? false);

  return (
    <div>
      <AuthField
        {...props}
        autoCapitalize="none"
        icon="lock"
        onKeyUp={watchCapsLock}
        spellCheck={false}
        trailing={
          <button
            aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            aria-pressed={visible}
            className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--on-surface-variant)] transition hover:bg-[var(--surface-container)] hover:text-[var(--primary)] active:scale-90"
            onClick={() => setVisible((value) => !value)}
            type="button"
          >
            <Icon className="!text-[21px]" name={visible ? "visibility_off" : "visibility"} />
          </button>
        }
        type={visible ? "text" : "password"}
      />
      {capsLock ? (
        <p className="mt-1.5 text-[13px] font-medium text-[var(--status-warning-text)]" role="status">
          Phím Caps Lock đang bật.
        </p>
      ) : null}
    </div>
  );
}

const STRENGTH = ["Chưa đạt", "Yếu", "Tạm được", "Gần đạt", "Đạt yêu cầu"];

export function PasswordStrength({ value }: { value: string }) {
  const passed = PASSWORD_RULES.filter((rule) => rule.test(value)).length;
  const tone = passed === PASSWORD_RULES.length ? "var(--primary)" : passed >= 2 ? "#b7791f" : "var(--error)";
  return (
    <div>
      <div aria-hidden="true" className="flex gap-1.5">
        {PASSWORD_RULES.map((rule, index) => (
          <span
            className="h-1.5 flex-1 rounded-full transition-colors duration-300"
            key={rule.label}
            style={{ background: value && index < passed ? tone : "var(--surface-container-high)" }}
          />
        ))}
      </div>
      <p className="mt-2 text-[13px] font-semibold" role="status">
        Độ mạnh mật khẩu: {value ? STRENGTH[passed] : "chưa nhập"}
      </p>
      <ul className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] leading-5 text-[var(--on-surface-variant)]">
        {PASSWORD_RULES.map((rule) => {
          const done = rule.test(value);
          return (
            <li className={`flex items-start gap-1.5 transition-colors ${done ? "text-[var(--primary)]" : ""}`} key={rule.label}>
              <Icon className="mt-0.5 !text-[16px]" name={done ? "check_circle" : "radio_button_unchecked"} />
              {rule.label}
              <span className="tc-sr-only">{done ? " (đã đạt)" : " (chưa đạt)"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Six boxes that behave like one field: typing, pasting, autofill and arrow keys. */
export function OtpInput({
  autoFocus,
  disabled,
  invalid,
  label,
  onChange,
  value,
}: {
  autoFocus?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  label: string;
  /** Six places; an empty one is a space. */
  onChange: (value: string) => void;
  value: string;
}) {
  const boxes = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, index) => value[index]?.trim() ?? "");
  const focus = (index: number) => boxes.current[Math.max(0, Math.min(5, index))]?.focus();

  function write(index: number, text: string) {
    const typed = text.replace(/\D/g, "");
    const next = [...digits];
    if (!typed) {
      next[index] = "";
    } else {
      // A whole code (paste or autofill) fills from the start.
      const start = typed.length >= 6 ? 0 : index;
      typed.slice(0, 6 - start).split("").forEach((digit, offset) => (next[start + offset] = digit));
      focus(start + typed.length);
    }
    onChange(next.map((digit) => digit || " ").join("").trimEnd());
  }

  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="auth-otp grid grid-cols-6 gap-2 sm:gap-3" data-invalid={invalid}>
        {digits.map((digit, index) => (
          <input
            aria-invalid={invalid}
            aria-label={`Chữ số ${index + 1}`}
            autoComplete={index === 0 ? "one-time-code" : "off"}
            autoFocus={autoFocus && index === 0}
            className="h-14 min-w-0 rounded-[14px] border border-[var(--surface-container-highest)] bg-white text-center text-2xl font-semibold outline-none sm:h-16"
            inputMode="numeric"
            key={index}
            // Typing over a filled box arrives as two characters; keep the new one.
            onChange={(event) =>
              write(index, digit && event.target.value.length === 2 ? event.target.value.replace(digit, "") : event.target.value)
            }
            onFocus={(event) => event.target.select()}
            onKeyDown={(event) => {
              if (event.key === "Backspace" && !digit) focus(index - 1);
              if (event.key === "ArrowLeft") focus(index - 1);
              if (event.key === "ArrowRight") focus(index + 1);
            }}
            onPaste={(event) => {
              event.preventDefault();
              write(index, event.clipboardData.getData("text"));
            }}
            ref={(element) => {
              boxes.current[index] = element;
            }}
            value={digit}
          />
        ))}
      </div>
    </fieldset>
  );
}

export const isCompleteCode = (value: string) => /^\d{6}$/.test(value);

export function SubmitButton({
  busy,
  children,
  disabled,
  icon = "arrow_forward",
}: {
  busy?: boolean;
  children: ReactNode;
  disabled?: boolean;
  icon?: string;
}) {
  return (
    <button aria-busy={busy} className="home-btn home-btn-solid auth-submit" disabled={disabled || busy} type="submit">
      {busy ? <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
      {busy ? null : <Icon className="!text-[20px]" name={icon} />}
    </button>
  );
}

export function AuthNotice({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "success" }) {
  const error = tone === "error";
  return (
    <div
      className={`auth-badge flex items-start gap-2.5 rounded-[14px] border px-3.5 py-3 text-sm font-medium leading-6 ${
        error
          ? "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
          : "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
      }`}
      role={error ? "alert" : "status"}
    >
      <Icon className="mt-0.5 !text-[20px]" fill name={error ? "error" : "check_circle"} />
      <div>{children}</div>
    </div>
  );
}

/** The whole-screen outcome of a step: done, or check your inbox. */
export function AuthResult({
  action,
  children,
  icon,
  title,
}: {
  action: { href: string; label: string };
  children: ReactNode;
  icon: string;
  title: string;
}) {
  return (
    <div className="text-center" role="status">
      <span className="auth-badge mx-auto grid h-24 w-24 place-items-center rounded-full bg-[var(--primary-fixed)] text-[var(--primary)] ring-8 ring-[var(--primary-fixed)]/50">
        <Icon className="!text-[48px]" name={icon} />
      </span>
      <h1 className="font-headline mt-7 text-3xl font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="mt-3 break-words text-[15px] leading-7 text-[var(--on-surface-variant)]">{children}</p>
      <Link className="home-btn home-btn-solid auth-submit mt-7" href={action.href}>
        {action.label}
        <Icon className="!text-[20px]" name="arrow_forward" />
      </Link>
    </div>
  );
}

export function SignupSteps({ current, tutor }: { current: number; tutor: boolean }) {
  const steps = ["Tài khoản", "Xác thực email", "Đăng nhập", ...(tutor ? ["Hồ sơ gia sư"] : [])];
  return (
    <ol aria-label="Các bước đăng ký" className="mb-6 flex gap-2">
      {steps.map((step, index) => (
        <li aria-current={index === current ? "step" : undefined} className="min-w-0 flex-1" key={step}>
          <span
            className={`block h-1.5 rounded-full transition-colors duration-500 ${index <= current ? "bg-[var(--primary)]" : "bg-[var(--surface-container-high)]"}`}
          />
          <span
            className={`mt-1.5 block text-xs leading-4 ${index === current ? "font-semibold text-[var(--primary)]" : "text-[var(--on-surface-variant)]"}`}
          >
            {index + 1}. {step}
          </span>
        </li>
      ))}
    </ol>
  );
}
