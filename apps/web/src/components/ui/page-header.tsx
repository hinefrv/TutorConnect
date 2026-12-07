import type { ReactNode } from "react";
import { cn } from "./utils";

export function PageHeader({
  actions,
  className = "",
  description,
  eyebrow,
  title,
}: {
  actions?: ReactNode;
  className?: string;
  description?: ReactNode;
  eyebrow?: string;
  title: ReactNode;
}) {
  return (
    <header className={cn("tc-flow-safe flex flex-col justify-between gap-4 md:flex-row md:items-end", className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1.5 text-xs font-medium text-[var(--primary)]">{eyebrow}</p> : null}
        <h1 className="font-headline tc-text-safe text-2xl font-semibold tracking-tight text-[var(--on-surface)] sm:text-[28px]">{title}</h1>
        {description ? <p className="tc-text-safe mt-1.5 max-w-2xl text-sm leading-6 text-[var(--on-surface-variant)]">{description}</p> : null}
      </div>
      {actions ? <div className="tc-actions-wrap min-w-0 md:justify-end">{actions}</div> : null}
    </header>
  );
}
