"use client";

import { Icon } from "@/components/ui";

// Only when the API runs with EMAIL_DEV_MODE does it return the code; then it is shown here.
export const AUTH_CODE_NOTICE_KEYS = {
  passwordReset: "tc_password_reset_code_notice",
  verification: "tc_email_verification_code_notice",
} as const;

export type AuthCodeNotice = {
  code: string;
  email: string;
};

export function readAuthCodeNotice(key: string, email: string) {
  if (typeof window === "undefined") return null;

  const raw = window.sessionStorage.getItem(key);
  if (!raw) return null;

  try {
    const payload = JSON.parse(raw) as AuthCodeNotice;
    if (payload.email !== email || !/^\d{6}$/.test(payload.code)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function saveAuthCodeNotice(key: string, payload: AuthCodeNotice) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(key, JSON.stringify(payload));
}

export function AuthCodeNotification({ code, onUse }: { code: string; onUse: (code: string) => void }) {
  return (
    <aside
      aria-label="Mã thử nghiệm"
      className="flex flex-wrap items-center gap-3 rounded-[14px] border border-dashed border-[var(--secondary)] bg-[var(--secondary-fixed)] px-3.5 py-2.5 text-sm"
    >
      <Icon className="!text-[20px] text-[var(--secondary-container)]" name="science" />
      <p className="min-w-0 flex-1">
        Chế độ thử nghiệm, mã của bạn: <strong className="tracking-[0.2em]">{code}</strong>
      </p>
      <button
        className="min-h-9 rounded-full bg-white px-3.5 font-semibold text-[var(--secondary-container)] transition hover:-translate-y-0.5"
        onClick={() => onUse(code)}
        type="button"
      >
        Điền mã
      </button>
    </aside>
  );
}
