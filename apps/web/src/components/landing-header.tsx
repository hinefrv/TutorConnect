"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Avatar, Icon } from "@/components/ui";
import { getCurrentUser, type PublicUser } from "@/lib/api";
import { clearTokens, getAccessToken } from "@/lib/auth-storage";
import { getMyTutorProfile } from "@/lib/tutor-api";

export function LandingHeader() {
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
      .then((result) => {
        setUser(result.user);
        setSessionState("user");
        if (result.user.role === "TUTOR") {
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

  const dashboardHref = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN" ? "/admin/dashboard" : user?.role === "TUTOR" ? "/tutor/dashboard" : "/dashboard";

  return (
    <header className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--outline-variant)] bg-[var(--surface)]/95 backdrop-blur-xs">
      <div className="mx-auto flex min-h-[72px] w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8 lg:px-20">
        <BrandLogo />

        <nav aria-label="Điều hướng trang chủ" className="hidden items-center gap-8 md:flex">
          <Link
            className="py-1 text-sm font-medium text-[var(--on-surface-variant)] transition-colors duration-[var(--duration-base)] hover:text-[var(--on-surface)]"
            href="/tutors"
          >
            Tìm gia sư
          </Link>
          <a
            className="py-1 text-sm font-medium text-[var(--on-surface-variant)] transition-colors duration-[var(--duration-base)] hover:text-[var(--on-surface)]"
            href="#how-it-works"
          >
            Cách hoạt động
          </a>
          <a
            className="py-1 text-sm font-medium text-[var(--on-surface-variant)] transition-colors duration-[var(--duration-base)] hover:text-[var(--on-surface)]"
            href="#resources"
          >
            Trở thành gia sư
          </a>
        </nav>

        <div className="flex items-center gap-4 sm:gap-6">
          {sessionState === "user" && user ? (
            <>
              <NotificationBell buttonClassName="relative hidden h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)] md:inline-flex" />
              <Link
                aria-label="Tin nhắn"
                className="hidden h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)] md:inline-flex"
                href="/messages"
              >
                <Icon className="text-[20px]" name="chat_bubble_outline" />
              </Link>
              <Link
                className="flex items-center gap-2 rounded-full border border-[var(--outline-variant)] bg-white py-1 pl-1 pr-3 transition-colors hover:border-[var(--outline)]"
                href={dashboardHref}
              >
                <Avatar name={user.fullName} size="sm" src={avatarUrl} />
                <span className="hidden max-w-28 truncate text-sm font-medium text-[var(--on-surface)] lg:inline">{user.fullName}</span>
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
      </div>
    </header>
  );
}
