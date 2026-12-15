"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { BrandLogo } from "@/components/brand-logo";
import { Avatar, Badge, Button, Icon } from "@/components/ui";
import { getCurrentUser, type PublicUser } from "@/lib/api";
import { clearTokens, getAccessToken, isCookieSessionToken } from "@/lib/auth-storage";
import { API_ORIGIN } from "@/lib/config";
import { getLearningMe, type LearningMe } from "@/lib/learning-api";
import { visibleNav, type DashboardRole, type DashboardSection, type NavItem } from "@/lib/workspace-nav";
import { useSelectedLearner } from "@/lib/selected-learner";
import { getMyNotifications, markAllNotificationsRead, markNotificationRead, type NotificationItem } from "@/lib/notification-api";
import { getMyTutorProfile, type TutorProfile } from "@/lib/tutor-api";

export type { DashboardRole, DashboardSection };

const ROLE_LABELS: Record<
  DashboardRole,
  { action?: { href: string; icon: string; label: string }; defaultName: string; subtitle: string; title: string }
> = {
  admin: {
    action: { href: "/admin/tutors", icon: "verified_user", label: "Duyệt hồ sơ" },
    defaultName: "Quản trị viên",
    subtitle: "Bộ quản trị",
    title: "Tutor Admin",
  },
  tutor: { defaultName: "Gia sư", subtitle: "Không gian gia sư", title: "TutorConnect" },
  student: {
    action: { href: "/tutors", icon: "event_available", label: "Đặt lịch học" },
    defaultName: "Học viên",
    subtitle: "Góc học tập",
    title: "TutorConnect",
  },
};

const MOBILE_PRIMARY = 4;

export function RoleDashboardShell({
  active,
  children,
  role,
}: {
  active: DashboardSection;
  children: ReactNode;
  role: DashboardRole;
}) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [profile, setProfile] = useState<TutorProfile | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [authorizedRole, setAuthorizedRole] = useState<DashboardRole | null>(null);
  const [learning, setLearning] = useState<LearningMe | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const selectedLearner = useSelectedLearner();
  const labels = ROLE_LABELS[role];
  const authChecked = authorizedRole === role;

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      router.replace("/auth/login");
      return;
    }

    getCurrentUser(token)
      .then(async ({ user: currentUser }) => {
        if (!canAccessRole(currentUser.role, role)) {
          router.replace(defaultDashboardForRole(currentUser.role));
          return undefined;
        }

        if (role === "student") {
          const summary = await getLearningMe(token).catch(() => null);
          setLearning(summary);
        }

        setUser(currentUser);
        setAuthorizedRole(role);
        getMyNotifications(token)
          .then((result) => {
            setUnreadNotifications(result.unreadCount);
            setNotifications(result.items);
          })
          .catch(() => undefined);
        if (role === "tutor" && currentUser.role === "TUTOR") {
          return getMyTutorProfile(token).then(setProfile).catch(() => undefined);
        }
        return undefined;
      })
      .catch(() => {
        if (getAccessToken()) {
          // The session is still good; the API is just unreachable.
          setLoadFailed(true);
          return;
        }
        setUser(null);
        setProfile(null);
        setAuthorizedRole(null);
        router.replace("/auth/login");
      });
  }, [role, router]);

  useEffect(() => {
    function handleAccountUpdated(event: Event) {
      const nextUser = (event as CustomEvent<PublicUser>).detail;
      if (nextUser?.id) {
        setUser(nextUser);
      }
    }

    window.addEventListener("account:updated", handleAccountUpdated);
    return () => window.removeEventListener("account:updated", handleAccountUpdated);
  }, []);

  useEffect(() => {
    if (!authChecked) return;
    const token = getAccessToken();
    if (!token) return;

    const syncNotifications = () => {
      const activeToken = getAccessToken();
      if (!activeToken) return;
      getMyNotifications(activeToken)
        .then((result) => {
          setUnreadNotifications(result.unreadCount);
          setNotifications(result.items);
        })
        .catch(() => undefined);
    };

    const socket = io(API_ORIGIN, {
      auth: isCookieSessionToken(token) ? undefined : { token },
      withCredentials: true,
    });
    socket.on("conversation:updated", syncNotifications);
    window.addEventListener("focus", syncNotifications);

    return () => {
      socket.disconnect();
      window.removeEventListener("focus", syncNotifications);
    };
  }, [authChecked]);

  const displayName = useMemo(() => {
    if (role === "tutor") return profile?.fullName || user?.fullName || labels.defaultName;
    return user?.fullName || labels.defaultName;
  }, [labels.defaultName, profile?.fullName, role, user?.fullName]);

  const roleText = role === "admin" ? (user?.role === "SUPER_ADMIN" ? "Quản trị cấp cao" : "Quản trị hệ thống") : labels.subtitle;
  // The menu follows the learner being viewed.
  const viewed = learning?.learners.find((item) => item.id === selectedLearner) ?? learning?.learners[0];
  const capabilities = viewed?.capabilities;
  // Someone only following cannot book a lesson in that learner's place.
  const action = viewed && !viewed.capabilities.includes("lessons:manage") ? undefined : labels.action;
  const navItems = visibleNav(role, capabilities);
  const isActive = (item: NavItem) => active === item.key || (active === "approvals" && item.key === "tutors");

  async function handleLogout() {
    await clearTokens();
    router.replace("/auth/login");
  }

  async function refreshNotifications() {
    const token = getAccessToken();
    if (!token) return;

    setNotificationsLoading(true);
    setNotificationsError("");
    try {
      const result = await getMyNotifications(token);
      setUnreadNotifications(result.unreadCount);
      setNotifications(result.items);
    } catch (requestError) {
      setNotificationsError(requestError instanceof Error ? requestError.message : "Không thể tải thông báo.");
    } finally {
      setNotificationsLoading(false);
    }
  }

  function handleToggleNotifications() {
    setNotificationsOpen((currentOpen) => {
      const nextOpen = !currentOpen;
      if (nextOpen) {
        void refreshNotifications();
      }
      return nextOpen;
    });
  }

  async function handleReadNotification(item: NotificationItem) {
    const token = getAccessToken();
    if (!token) return;

    if (!item.readAt) {
      try {
        const updated = await markNotificationRead(token, item.id);
        setNotifications((current) => current.map((entry) => (entry.id === item.id ? updated : entry)));
        setUnreadNotifications((count) => Math.max(0, count - 1));
      } catch {
        return;
      }
    }

    if (item.actionUrl) {
      setNotificationsOpen(false);
      router.push(item.actionUrl);
    }
  }

  async function handleReadAllNotifications() {
    const token = getAccessToken();
    if (!token || notificationsLoading) return;

    setNotificationsLoading(true);
    setNotificationsError("");
    try {
      const result = await markAllNotificationsRead(token);
      setUnreadNotifications(result.unreadCount);
      setNotifications(result.items);
    } catch (requestError) {
      setNotificationsError(requestError instanceof Error ? requestError.message : "Không thể cập nhật thông báo.");
    } finally {
      setNotificationsLoading(false);
    }
  }

  if (!authChecked) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--on-surface-variant)]">
        {loadFailed ? (
          <span role="alert">
            Không kết nối được máy chủ.{" "}
            <button className="underline underline-offset-4" onClick={() => window.location.reload()} type="button">
              Thử lại
            </button>
          </span>
        ) : (
          "Đang mở không gian làm việc..."
        )}
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--surface)] text-[var(--on-surface)]">
      <aside className="sticky left-0 top-0 hidden h-screen w-[240px] shrink-0 flex-col border-r border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-4 py-5 lg:flex">
        <div className="flex items-center justify-between gap-3 px-2 pb-5">
          <BrandLogo className="text-[var(--primary)]" href="/" label={labels.title} subtitle={labels.subtitle} />
        </div>

        <div className="mb-5 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface)] p-3">
          <div className="flex items-center gap-3">
            <Avatar name={displayName} size="md" src={user?.avatarUrl || (role === "tutor" ? profile?.avatarUrl : null)} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--on-surface-variant)]">Xin chào</p>
              <p className="truncate text-sm font-semibold text-[var(--on-surface)]">{displayName}</p>
            </div>
          </div>
          <Badge className="mt-2.5 max-w-full" tone={role === "admin" ? "warning" : role === "tutor" ? "success" : "info"}>
            <span className="truncate">{roleText}</span>
          </Badge>
        </div>

        <nav aria-label={`Điều hướng ${labels.subtitle}`} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink active={isActive(item)} item={item} key={item.key} />
          ))}
        </nav>

        <div className="mt-5 border-t border-[var(--outline-variant)] pt-4">
          {action ? (
            <Link
              className="mb-3 flex min-h-10 items-center justify-center gap-2 rounded-full bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] ease-[var(--ease-out)] hover:bg-[var(--primary-container)]"
              href={action.href}
            >
              <Icon className="text-[18px]" name={action.icon} />
              {action.label}
            </Link>
          ) : null}
          <Button className="mt-1 w-full justify-start px-3" leftIcon={<Icon className="text-[18px]" name="logout" />} onClick={handleLogout} variant="ghost">
            Đăng xuất
          </Button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-0">
        <header className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--outline-variant)] bg-[var(--surface)]/95 backdrop-blur-xs">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="min-w-0 flex-1">
              <BrandLogo className="text-[var(--primary)] lg:hidden" href="/" label={labels.title} subtitle={labels.subtitle} />
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {role === "admin" ? (
                <TopbarIconLink href="/admin/tutors" label="Duyệt hồ sơ" name="verified_user" />
              ) : (
                <TopbarIconLink href="/messages" label="Tin nhắn" name="chat_bubble_outline" />
              )}
              <div
                className="relative"
                onKeyDown={(event) => {
                  if (event.key === "Escape" && notificationsOpen) {
                    event.preventDefault();
                    setNotificationsOpen(false);
                  }
                }}
              >
                <button
                  aria-controls={notificationsOpen ? `${role}-notifications-panel` : undefined}
                  aria-expanded={notificationsOpen}
                  aria-label="Thông báo"
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)] focus-visible:shadow-[var(--focus-ring)]"
                  data-testid={`${role}-notifications-button`}
                  onClick={handleToggleNotifications}
                  type="button"
                >
                  <Icon className="text-[20px]" name="notifications" />
                  {unreadNotifications ? (
                    <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  ) : null}
                </button>
                {notificationsOpen ? (
                  <>
                    <button
                      aria-label="Đóng thông báo"
                      className="fixed inset-0 z-[var(--z-dropdown)] cursor-default bg-black/10 sm:bg-transparent"
                      onClick={() => setNotificationsOpen(false)}
                      type="button"
                    />
                  <section
                    aria-label="Thông báo"
                    className="absolute right-0 top-12 z-[calc(var(--z-dropdown)+1)] w-[min(92vw,400px)] overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] shadow-[var(--shadow-popover)]"
                    data-testid={`${role}-notifications-panel`}
                    id={`${role}-notifications-panel`}
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-[var(--outline-variant)] px-4 py-3">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-[var(--on-surface)]">Thông báo</h2>
                        <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">{unreadNotifications ? `${unreadNotifications} chưa đọc` : "Không có thông báo mới"}</p>
                      </div>
                      <button
                        className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--primary)] transition hover:bg-[var(--surface-container)] disabled:opacity-50"
                        disabled={!unreadNotifications || notificationsLoading}
                        onClick={handleReadAllNotifications}
                        type="button"
                      >
                        Đọc tất cả
                      </button>
                    </div>
                    {notificationsError ? <p className="m-3 rounded-lg bg-[var(--error-container)] p-3 text-xs font-medium text-[var(--error)]">{notificationsError}</p> : null}
                    <div className="max-h-[min(60vh,420px)] overflow-y-auto">
                      {notificationsLoading && !notifications.length ? (
                        <p className="p-5 text-sm text-[var(--on-surface-variant)]">Đang tải thông báo...</p>
                      ) : notifications.length ? (
                        notifications.map((item) => (
                          <button
                            className={[
                              "flex w-full gap-3 border-b border-[var(--outline-variant)] px-4 py-3 text-left transition last:border-b-0 hover:bg-[var(--surface)]",
                              item.readAt ? "bg-white" : "bg-[var(--primary-fixed)]/45",
                            ].join(" ")}
                            key={item.id}
                            onClick={() => handleReadNotification(item)}
                            type="button"
                          >
                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.readAt ? "bg-[var(--outline-variant)]" : "bg-[var(--primary)]"}`} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-[var(--on-surface)]">{item.title}</span>
                              <span className="mt-1 block line-clamp-2 text-xs leading-5 text-[var(--on-surface-variant)]">{item.body}</span>
                              <span className="mt-1.5 block text-[11px] font-medium text-[var(--outline)]">{formatNotificationTime(item.createdAt)}</span>
                            </span>
                            {item.actionUrl ? <Icon className="mt-4 text-base text-[var(--outline)]" name="chevron_right" /> : null}
                          </button>
                        ))
                      ) : (
                        <p className="p-5 text-sm text-[var(--on-surface-variant)]">Chưa có thông báo nào.</p>
                      )}
                    </div>
                  </section>
                  </>
                ) : null}
              </div>
              <div className="hidden h-7 w-px bg-[var(--outline-variant)] sm:block" />
              <div className="hidden min-w-0 text-right sm:block">
                <p className="max-w-40 truncate text-sm font-semibold leading-none text-[var(--on-surface)]">{displayName}</p>
                <p className="mt-1 text-xs text-[var(--on-surface-variant)]">{roleText}</p>
              </div>
              <Avatar name={displayName} size="md" src={user?.avatarUrl || (role === "tutor" ? profile?.avatarUrl : null)} />
            </div>
          </div>
        </header>
        <div className={active === "messages" ? "w-full flex-1" : "w-full flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pt-8"}>{children}</div>
      </main>

      <nav aria-label="Điều hướng di động" className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]/95 px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur-xs lg:hidden">
        {moreOpen ? (
          <div className="mx-auto mb-2 grid max-w-lg grid-cols-2 gap-1 border-b border-[var(--outline-variant)] pb-2" id="workspace-more">
            {navItems.slice(MOBILE_PRIMARY).map((item) => (
              <NavLink active={isActive(item)} item={item} key={item.key} />
            ))}
            {action ? (
              <Link className="flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[var(--primary)]" href={action.href}>
                <Icon className="text-[18px]" name={action.icon} />
                {action.label}
              </Link>
            ) : null}
            <button className="flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-[var(--on-surface-variant)]" onClick={handleLogout} type="button">
              <Icon className="text-[18px]" name="logout" />
              Đăng xuất
            </button>
          </div>
        ) : null}
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {navItems.slice(0, MOBILE_PRIMARY).map((item) => (
            <Link aria-current={isActive(item) ? "page" : undefined} className={mobileItemClass(isActive(item))} href={item.href} key={item.key}>
              <Icon className="text-[20px]" fill={isActive(item)} name={item.icon} />
              <span className="w-full truncate text-center">{item.label}</span>
            </Link>
          ))}
          <button
            aria-controls="workspace-more"
            aria-expanded={moreOpen}
            className={mobileItemClass(navItems.slice(MOBILE_PRIMARY).some(isActive))}
            onClick={() => setMoreOpen((value) => !value)}
            type="button"
          >
            <Icon className="text-[20px]" name={moreOpen ? "close" : "menu"} />
            <span>Thêm</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

function mobileItemClass(active: boolean) {
  return [
    "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium leading-tight transition-colors",
    active ? "bg-[var(--surface-container)] text-[var(--primary)]" : "text-[var(--on-surface-variant)] hover:bg-[var(--surface)] hover:text-[var(--primary)]",
  ].join(" ");
}

function canAccessRole(userRole: PublicUser["role"], dashboardRole: DashboardRole) {
  if (dashboardRole === "admin") return userRole === "ADMIN" || userRole === "SUPER_ADMIN";
  if (dashboardRole === "tutor") return userRole === "TUTOR";
  return userRole === "STUDENT";
}

function defaultDashboardForRole(userRole: PublicUser["role"]) {
  if (userRole === "ADMIN" || userRole === "SUPER_ADMIN") return "/admin/dashboard";
  if (userRole === "TUTOR") return "/tutor/dashboard";
  return "/dashboard";
}

function formatNotificationTime(value: string) {
  const createdAt = new Date(value).getTime();
  const diffMinutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));

  if (diffMinutes < 1) return "Vừa xong";
  if (diffMinutes < 60) return `${diffMinutes} phút trước`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;

  return new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function NavLink({ active, item }: { active: boolean; item: NavItem }) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={[
        "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-[var(--duration-base)] ease-[var(--ease-out)]",
        active
          ? "bg-[var(--surface-container)] text-[var(--primary)]"
          : "text-[var(--on-surface-variant)] hover:bg-[var(--surface)] hover:text-[var(--on-surface)]",
      ].join(" ")}
      href={item.href}
    >
      <Icon className="text-[18px]" fill={active} name={item.icon} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function TopbarIconLink({ href, label, name }: { href: string; label: string; name: string }) {
  return (
    <Link
      aria-label={label}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface-container)] hover:text-[var(--primary)] focus-visible:shadow-[var(--focus-ring)]"
      href={href}
    >
      <Icon className="text-[20px]" name={name} />
    </Link>
  );
}

export { Avatar, Icon };
