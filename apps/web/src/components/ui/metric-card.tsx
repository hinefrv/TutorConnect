import type { ReactNode } from "react";
import { Card } from "./card";
import { Icon } from "./icon";
import type { StatusTone } from "./badge";

const toneClasses: Record<StatusTone, string> = {
  danger: "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
  info: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
  neutral: "bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]",
  success: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]",
  warning: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]",
};

export function MetricCard({
  icon,
  label,
  note,
  tone = "info",
  value,
}: {
  icon: string;
  label: string;
  note?: ReactNode;
  tone?: StatusTone;
  value: ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-[var(--on-surface-variant)]">{label}</p>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${toneClasses[tone]}`}>
          <Icon className="text-[18px]" name={icon} />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[var(--on-surface)]">{value}</p>
      {note ? <p className="mt-1 text-xs text-[var(--on-surface-variant)]">{note}</p> : null}
    </Card>
  );
}
