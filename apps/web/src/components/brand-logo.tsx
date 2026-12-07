"use client";

import Link from "next/link";

export function BrandLogo({
  className = "",
  href = "/",
  label = "TutorConnect",
  subtitle,
}: {
  className?: string;
  href?: string;
  label?: string;
  subtitle?: string;
}) {
  return (
    <Link className={`inline-flex min-w-0 items-center gap-2.5 text-[var(--on-surface)] ${className}`} href={href}>
      <svg
        aria-hidden="true"
        className="h-6 w-6 shrink-0 text-[var(--primary)]"
        fill="none"
        viewBox="0 0 24 24"
      >
        <rect x="2.5" y="2.5" width="19" height="19" rx="4" stroke="currentColor" strokeWidth="1.5" />
        <path d="M7.5 8.5H16.5M12 8.5V16.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
        <circle cx="15.5" cy="14.5" r="1.5" fill="var(--accent)" />
      </svg>
      <span className="min-w-0">
        <span className="font-headline block truncate text-xl font-semibold leading-none tracking-tight text-[var(--on-surface)]">
          {label}
        </span>
        {subtitle ? <span className="mt-0.5 block truncate text-[11px] font-medium text-[var(--on-surface-variant)]">{subtitle}</span> : null}
      </span>
    </Link>
  );
}
