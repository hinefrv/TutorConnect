"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { AccountMenu, useSession, workspaceLink } from "@/components/marketplace/account-menu";
import { Icon } from "@/components/ui";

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
                <Link className="transition-colors hover:text-[var(--on-surface)]" href={isAuthenticated ? dashboardHref || "/settings" : "/auth/login"}>
                  {isAuthenticated ? (dashboardHref ? "Vào không gian làm việc" : "Tài khoản của tôi") : "Đăng nhập"}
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
            <Link className="inline-flex min-h-6 items-center text-sm text-[var(--primary)] underline-offset-4 hover:underline" href="/privacy">
              Quyền riêng tư và ghi âm
            </Link>
            <p className="pt-1 text-xs text-[var(--on-surface-variant)]">© 2026 TutorConnect.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const session = useSession();
  const workspace = workspaceLink(session);
  const iconButton = "relative h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)]";

  const isTutorsRoute = pathname?.startsWith("/tutors");

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <header className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--outline-variant)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="mx-auto flex min-h-[72px] w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8 lg:px-20">
          <BrandLogo className="sm:shrink-0" />

          <nav aria-label="Điều hướng công khai" className="hidden items-center gap-8 lg:flex">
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

          <div className="flex items-center gap-2 sm:gap-4">
            {session.state === "user" ? (
              <AccountMenu iconButtonClassName={iconButton} session={session} />
            ) : session.state === "guest" ? (
              <>
                <Link
                  className="inline-flex min-h-6 items-center whitespace-nowrap text-sm font-medium text-[var(--on-surface)] transition-colors duration-[var(--duration-base)] hover:text-[var(--primary)]"
                  href="/auth/login"
                >
                  Đăng nhập
                </Link>
                <Link
                  className="hidden items-center justify-center whitespace-nowrap rounded-full bg-[var(--primary)] px-6 py-2 text-sm font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)] sm:inline-flex"
                  href="/register"
                >
                  Đăng ký
                </Link>
              </>
            ) : null}
            {isTutorsRoute ? null : (
              <Link className="hidden items-center justify-center whitespace-nowrap rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--on-primary)] min-[420px]:inline-flex lg:!hidden" href="/tutors">
                Tìm gia sư
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <EditorialFooter dashboardHref={workspace?.href} isAuthenticated={session.state === "user"} />
    </div>
  );
}

export { Icon };
