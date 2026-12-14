import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import type { PublicTutorCard } from "@/lib/discovery-api";

export function AssistantTutorCard({ onNavigate, tutor }: { onNavigate: () => void; tutor: PublicTutorCard }) {
  const rating = Number(tutor.ratingAvg);
  const subjects = [...new Set(tutor.subjects.map((item) => item.subject.name))].join(", ");

  return (
    <Link
      className="assistant-rise group flex gap-3 rounded-[var(--radius-xl)] border border-[var(--outline-variant)] bg-white p-3 shadow-[var(--shadow-panel)] transition hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-[var(--shadow-raised)]"
      href={`/tutors/${tutor.id}`}
      onClick={onNavigate}
    >
      <Avatar name={tutor.fullName} size="lg" src={tutor.avatarUrl} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate text-sm font-semibold text-[var(--on-surface)]">{tutor.fullName}</span>
          <Icon className="!text-base text-[var(--primary)]" fill label="Đã xác minh" name="verified" />
        </span>
        <span className="block truncate text-xs text-[var(--on-surface-variant)]">{subjects || tutor.headline}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--on-surface-variant)]">
          <span className="flex items-center gap-0.5">
            <Icon className="!text-sm text-[var(--secondary)]" fill name="star" />
            {rating > 0 ? rating.toFixed(1) : "Mới"}
          </span>
          {tutor.experienceYears ? <span>{tutor.experienceYears} năm KN</span> : null}
          {tutor.locationCity ? <span className="truncate">{tutor.locationCity}</span> : null}
        </span>
        <span className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--secondary)]">
            {tutor.hourlyRate ? `${Number(tutor.hourlyRate).toLocaleString("vi-VN")}đ/giờ` : "Liên hệ"}
          </span>
          <span className="flex items-center text-xs font-medium text-[var(--primary)]">
            Xem hồ sơ
            <Icon className="!text-base transition group-hover:translate-x-0.5" name="chevron_right" />
          </span>
        </span>
      </span>
    </Link>
  );
}
