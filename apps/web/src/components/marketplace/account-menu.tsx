"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { Avatar, Icon } from "@/components/ui";
import { getCurrentUser, type PublicUser } from "@/lib/api";
import { clearTokens, getAccessToken } from "@/lib/auth-storage";
import { getLearningMe, type LearningMe } from "@/lib/learning-api";
import { getMyTutorProfile } from "@/lib/tutor-api";

export type Session = {
  state: "checking" | "guest" | "user";
  user: PublicUser | null;
  avatarUrl: string | null;
  learning: LearningMe | null;
};

const GUEST: Session = { state: "guest", user: null, avatarUrl: null, learning: null };

/** The signed-in state shown by every marketplace header. */
export function useSession(): Session {
  const [session, setSession] = useState<Session>({ ...GUEST, state: "checking" });

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      queueMicrotask(() => setSession(GUEST));
      return;
    }

    getCurrentUser(token)
      .then(async ({ user }) => {
        setSession({ state: "user", user, avatarUrl: user.avatarUrl, learning: null });
        if (user.role === "TUTOR") {
          const profile = await getMyTutorProfile(token).catch(() => null);
          if (profile) setSession((current) => ({ ...current, avatarUrl: profile.avatarUrl }));
        }
        if (user.role === "STUDENT") {
          const learning = await getLearningMe(token).catch(() => null);
          setSession((current) => ({ ...current, learning }));
        }
      })
      .catch(() => {
        clearTokens();
        setSession(GUEST);
      });
  }, []);

  return session;
}

export function workspaceLink(session: Session) {
  const role = session.user?.role;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return { href: "/admin/dashboard", label: "Trang quản trị" };
  if (role === "TUTOR") return { href: "/tutor/dashboard", label: "Không gian giảng dạy" };
  // A member with no lessons yet has no workspace to go to.
  return session.learning?.workspaceUnlocked ? { href: "/dashboard", label: "Góc học tập" } : null;
}

export function AccountMenu({ session, iconButtonClassName }: { session: Session; iconButtonClassName: string }) {
  const [open, setOpen] = useState(false);
  const { user } = session;
  if (!user) return null;

  const workspace = workspaceLink(session);
  const settingsHref = user.role === "TUTOR" ? "/tutor/settings" : user.role === "STUDENT" ? "/settings" : "/admin/settings";
  const items = [
    workspace ? { ...workspace, icon: "dashboard" } : { href: "/tutors", label: "Tìm gia sư", icon: "search" },
    { href: "/messages", label: "Tin nhắn", icon: "mail" },
    { href: "/notifications", label: "Thông báo", icon: "notifications" },
    ...(user.role === "STUDENT" ? [{ href: "/family", label: "Gia đình", icon: "family_restroom" }] : []),
    { href: settingsHref, label: "Quản lý tài khoản", icon: "manage_accounts" },
  ];

  return (
    <div className="flex items-center gap-2" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <NotificationBell buttonClassName={`hidden sm:inline-flex ${iconButtonClassName}`} />
      <div className="relative">
        <button
          aria-expanded={open}
          aria-haspopup="true"
          aria-label={`Tài khoản ${user.fullName}`}
          className="flex items-center gap-2 rounded-full border border-[var(--outline-variant)] bg-white py-1 pl-1 pr-2 text-[var(--on-surface)] transition-colors hover:border-[var(--outline)]"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          <Avatar name={user.fullName} size="sm" src={session.avatarUrl} />
          <span className="hidden max-w-28 truncate text-sm font-medium lg:inline">{user.fullName}</span>
          <Icon className="text-[18px]" name="expand_more" />
        </button>
        {open ? (
          <>
            <button aria-label="Đóng menu tài khoản" className="fixed inset-0 cursor-default" onClick={() => setOpen(false)} type="button" />
            <ul className="absolute right-0 top-12 z-[var(--z-dropdown)] w-60 overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-white py-1 text-[var(--on-surface)] shadow-[var(--shadow-popover)]">
              <li className="border-b border-[var(--outline-variant)] px-4 py-2.5">
                <p className="truncate text-sm font-semibold">{user.fullName}</p>
                <p className="truncate text-xs text-[var(--on-surface-variant)]">{user.email}</p>
              </li>
              {items.map((item) => (
                <li key={item.href}>
                  <Link className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-[var(--surface-container)]" href={item.href} onClick={() => setOpen(false)}>
                    <Icon className="text-[18px]" name={item.icon} />
                    {item.label}
                  </Link>
                </li>
              ))}
              <li className="border-t border-[var(--outline-variant)]">
                <button
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-[var(--surface-container)]"
                  onClick={() => {
                    clearTokens();
                    window.location.assign("/");
                  }}
                  type="button"
                >
                  <Icon className="text-[18px]" name="logout" />
                  Đăng xuất
                </button>
              </li>
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
