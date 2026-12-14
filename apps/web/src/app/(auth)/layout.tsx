import "@/components/home/home.css";
import "@/components/auth/auth.css";
import { Suspense, type ReactNode } from "react";
import { AuthShell } from "@/components/auth/auth-shell";

// One shell for every account screen, so the artwork stays put while the form changes.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="min-h-dvh bg-[var(--surface)]" />}>
      <AuthShell>{children}</AuthShell>
    </Suspense>
  );
}
