"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Button, FeedbackState, PageHeader, Skeleton } from "@/components/ui";
import { getCurrentUser } from "@/lib/api";
import { getAccessToken } from "@/lib/auth-storage";
import { getMyNotifications, markAllNotificationsRead, markNotificationRead, type NotificationItem } from "@/lib/notification-api";
import type { DashboardRole } from "@/lib/workspace-nav";

export default function NotificationsPage() {
  const router = useRouter();
  const [role, setRole] = useState<DashboardRole | null>(null);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      router.replace("/auth/login?next=/notifications");
      return;
    }
    getCurrentUser(token)
      .then(({ user }) => setRole(user.role === "TUTOR" ? "tutor" : user.role === "STUDENT" ? "student" : "admin"))
      .catch(() => router.replace("/auth/login?next=/notifications"));
    getMyNotifications(token)
      .then((result) => setItems(result.items))
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Không thể tải thông báo."));
  }, [router]);

  async function open(item: NotificationItem) {
    const token = getAccessToken();
    if (!token) return;
    if (!item.readAt) {
      const updated = await markNotificationRead(token, item.id).catch(() => null);
      if (updated) setItems((current) => current?.map((entry) => (entry.id === item.id ? updated : entry)) ?? null);
    }
    if (item.actionUrl) router.push(item.actionUrl);
  }

  async function readAll() {
    const token = getAccessToken();
    if (!token) return;
    await markAllNotificationsRead(token)
      .then((result) => setItems(result.items))
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Không thể cập nhật thông báo."));
  }

  if (!role) {
    return <main className="flex min-h-screen items-center justify-center text-sm text-[var(--on-surface-variant)]">Đang mở thông báo...</main>;
  }

  return (
    <RoleDashboardShell active="notifications" role={role}>
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-6">
        <PageHeader
          actions={
            <Button disabled={!items?.some((item) => !item.readAt)} onClick={readAll} variant="outline">
              Đánh dấu đã đọc
            </Button>
          }
          description="Cập nhật về lịch học, thanh toán và hồ sơ của bạn."
          title="Thông báo"
        />
        {error ? (
          <FeedbackState description={error} title="Có lỗi xảy ra" tone="error" />
        ) : !items ? (
          <Skeleton className="h-48" />
        ) : items.length ? (
          <ul className="divide-y divide-[var(--outline-variant)] overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-white">
            {items.map((item) => (
              <li key={item.id}>
                <button className={`block w-full px-4 py-3 text-left hover:bg-[var(--surface)] ${item.readAt ? "" : "bg-[var(--primary-fixed)]/45"}`} onClick={() => open(item)} type="button">
                  <span className="block text-sm font-semibold">
                    {item.title}
                    {item.readAt ? "" : <span className="ml-2 text-xs font-medium text-[var(--primary)]">Mới</span>}
                  </span>
                  <span className="mt-1 block text-sm text-[var(--on-surface-variant)]">{item.body}</span>
                  <span className="mt-1 block text-xs text-[var(--outline)]">{new Date(item.createdAt).toLocaleString("vi-VN")}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <FeedbackState description="Thông báo mới sẽ xuất hiện ở đây." title="Chưa có thông báo" tone="empty" />
        )}
      </div>
    </RoleDashboardShell>
  );
}
