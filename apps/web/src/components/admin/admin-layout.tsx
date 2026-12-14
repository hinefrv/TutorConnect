"use client";

import { ReactNode } from "react";
import { Avatar, Icon, RoleDashboardShell, type DashboardSection } from "@/components/layouts/role-dashboard-shell";

export type AdminSection = Extract<DashboardSection, "dashboard" | "users" | "tutors" | "enrollments" | "bookings" | "payments" | "recordings" | "family" | "programs" | "ai" | "audit" | "reviews" | "system" | "settings">;

export function AdminLayout({
  active,
  children,
}: {
  active: AdminSection;
  children: ReactNode;
}) {
  return (
    <RoleDashboardShell active={active} role="admin">
      {children}
    </RoleDashboardShell>
  );
}

export { Avatar, Icon };
