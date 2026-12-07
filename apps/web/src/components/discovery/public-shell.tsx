"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Avatar, Icon } from "@/components/ui";
import { getCurrentUser, type PublicUser } from "@/lib/api";
import { clearTokens, getAccessToken } from "@/lib/auth-storage";
import { getMyTutorProfile } from "@/lib/tutor-api";

export function EditorialFooter({ dashboardHref, isAuthenticated }: { dashboardHref?: string; isAuthenticated?: boolean }) {
  return (
    <footer className="border-t border-[var(--outline-variant)] bg-[var(--surface)]">
      <div className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-20 lg:py-16">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-3">
            <BrandLogo href="/" />
            <p className="text-sm leading-6 text-[var(--on-surface-variant)]">
              Nền tảng kết nối gia sư 1-kèm-1 đã xác minh dành cho học sinh và phụ huynh Việt Nam.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--on-surface)]">Khám phá</h3>
            <ul className="flex flex-col gap-2 text-sm text-[var(--on-surface-variant)]">
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href="/tutors">
                  Tìm gia sư
                </Link>
              </li>
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href="/#how-it-works">
                  Cách hoạt động
                </Link>
              </li>
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href="/#resources">
                  Trở thành gia sư
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--on-surface)]">Tài khoản</h3>
            <ul className="flex flex-col gap-2 text-sm text-[var(--on-surface-variant)]">
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href={isAuthenticated && dashboardHref ? dashboardHref : "/auth/login"}>
                  {isAuthenticated ? "Vào không gian làm việc" : "Đăng nhập"}
                </Link>
              </li>
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href="/register">
                  Đăng ký tài khoản
                </Link>
              </li>
              <li>
                <Link className="transition-colors hover:text-[var(--on-surface)]" href="/messages">
                  Tin nhắn
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--on-surface)]">Minh bạch</h3>
            <ul className="flex flex-col gap-2 text-sm text-[var(--on-surface-variant)]">
              <li>Hồ sơ & bằng cấp có trạng thái xác minh</li>
              <li>Học phí niêm yết rõ ràng trước khi đặt</li>
            </ul>
            <p className="pt-1 text-xs text-[var(--on-surface-variant)]">© 2026 TutorConnect.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<"checking" | "guest" | "user">("checking");

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      queueMicrotask(() => setSessionState("guest"));
      return;
    }

    getCurrentUser(token)
      .then(({ user: currentUser }) => {
        setUser(currentUser);
        setSessionState("user");
        if (currentUser.role === "TUTOR") {
          return getMyTutorProfile(token).then((profile) => setAvatarUrl(profile.avatarUrl)).catch(() => undefined);
        }
        return undefined;
      })
      .catch(() => {
        clearTokens();
        setUser(null);
        setAvatarUrl(null);
        setSessionState("guest");
      });
  }, []);

  const dashboardHref = useMemo(() => {
    if (user?.role === "ADMIN" || user?.role === "SUPER_ADMIN") return "/admin/dashboard";
    if (user?.role === "TUTOR") return "/tutor/dashboard";
    return "/dashboard";
  }, [user?.role]);

  const isTutorsRoute = pathname?.startsWith("/tutors");

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <header className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--outline-variant)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex min-h-[72px] w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8 lg:px-20">
          <BrandLogo />

          <nav aria-label="Điều hướng công khai" className="hidden items-center gap-8 md:flex">
            <Link
              aria-current={isTutorsRoute ? "page" : undefined}
              className={[
                "py-1 text-sm font-medium transition-colors duration-[var(--duration-base)]",
                isTutorsRoute
                  ? "border-b-2 border-[var(--primary)] text-[var(--primary)]"
                  : "text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]",
              ].join(" ")}
              href="/tutors"
            >
              Tìm gia sư
            </Link>
            <Link
              className="py-1 text-sm font-medium text-[var(--on-surface-variant)] transition-colors duration-[var(--duration-base)] hover:text-[var(--on-surface)]"
              href="/#how-it-works"
            >
              Cách hoạt động
            </Link>
            <Link
              className="py-1 text-sm font-medium text-[var(--on-surface-variant)] transition-colors duration-[var(--duration-base)] hover:text-[var(--on-surface)]"
              href="/#resources"
            >
              Trở thành gia sư
            </Link>
          </nav>

          <div className="hidden items-center gap-4 md:flex">
            {sessionState === "user" && user ? (
              <>
                <Link
                  aria-label="Tin nhắn"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)]"
                  href="/messages"
                >
                  <Icon className="text-[20px]" name="chat_bubble_outline" />
                </Link>
                <NotificationBell buttonClassName="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)]" />
                <Link
                  className="flex items-center gap-2 rounded-full border border-[var(--outline-variant)] bg-white py-1 pl-1 pr-3 transition-colors hover:border-[var(--outline)]"
                  href={dashboardHref}
                >
                  <Avatar name={user.fullName} size="sm" src={avatarUrl} />
                  <span className="hidden max-w-32 truncate text-sm font-medium text-[var(--on-surface)] lg:inline">{user.fullName}</span>
                </Link>
              </>
            ) : (
              <>
                <Link
                  className="text-sm font-medium text-[var(--on-surface)] transition-colors duration-[var(--duration-base)] hover:text-[var(--primary)]"
                  href="/auth/login"
                >
                  Đăng nhập
                </Link>
                <Link
                  className="inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--primary)] px-6 py-2 text-sm font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)]"
                  href="/register"
                >
                  Đăng ký
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <Link
              aria-label={sessionState === "user" ? "Vào dashboard" : "Đăng nhập"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)]"
              href={sessionState === "user" ? dashboardHref : "/auth/login"}
            >
              <Icon name={sessionState === "user" ? "account_circle" : "login"} />
            </Link>
            <Link
              className="inline-flex items-center justify-center rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--on-primary)]"
              href="/tutors"
            >
              Tìm gia sư
            </Link>
          </div>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <EditorialFooter dashboardHref={dashboardHref} isAuthenticated={sessionState === "user"} />
    </div>
  );
}

export { Icon };
