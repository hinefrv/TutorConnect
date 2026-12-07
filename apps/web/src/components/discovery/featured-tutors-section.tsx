"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, Skeleton } from "@/components/ui";
import { PublicTutorCard, PublicTeachingMode, searchPublicTutors } from "@/lib/discovery-api";

const API_ASSET_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/api\/v1\/?$/, "");

function resolveImageSrc(src?: string | null) {
  if (!src) return "";
  if (src.startsWith("/uploads/")) return `${API_ASSET_ORIGIN}${src}`;
  return src;
}

function formatMoney(value: string | null) {
  const amount = Number(value || 0);
  if (!amount) return "Liên hệ";
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ / giờ`;
}

function teachingModeLabel(mode: PublicTeachingMode) {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "Trực tiếp";
  return "Online & Trực tiếp";
}

export function FeaturedTutorsSection() {
  const [tutors, setTutors] = useState<PublicTutorCard[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "empty">("loading");

  useEffect(() => {
    let cancelled = false;

    searchPublicTutors({ sort: "RATING_DESC", pageSize: "3" })
      .then((res) => {
        if (cancelled) return;
        setTutors(res.items.slice(0, 3));
        setStatus(res.items.length ? "ready" : "empty");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("empty");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "empty") {
    return (
      <section className="border-t border-[var(--outline-variant)]" id="featured-tutors">
        <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8 lg:px-20 lg:py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-baseline">
            <h2 className="font-headline text-3xl font-semibold tracking-tight text-[var(--on-surface)] lg:text-4xl">
              Gia sư tiêu biểu tuần này
            </h2>
            <Link
              className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 transition-colors hover:text-[var(--primary-container)] hover:underline"
              href="/tutors"
            >
              Xem tất cả gia sư →
            </Link>
          </div>
          <div className="mt-8 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-8 text-center">
            <p className="text-sm text-[var(--on-surface-variant)]">
              Khám phá danh sách gia sư đã xác minh hồ sơ theo môn học, cấp học và khung giờ rảnh thực tế.
            </p>
            <Link
              className="mt-4 inline-flex items-center justify-center rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-container)]"
              href="/tutors"
            >
              Xem danh sách gia sư
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="border-t border-[var(--outline-variant)]" id="featured-tutors">
      <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8 lg:px-20 lg:py-24">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-baseline">
          <h2 className="font-headline text-3xl font-semibold tracking-tight text-[var(--on-surface)] lg:text-4xl">
            Gia sư tiêu biểu tuần này
          </h2>
          <Link
            className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 transition-colors hover:text-[var(--primary-container)] hover:underline"
            href="/tutors"
          >
            Xem tất cả gia sư →
          </Link>
        </div>

        {status === "loading" ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                className="flex flex-col gap-4 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-4"
                key={idx}
              >
                <Skeleton className="aspect-[4/3] w-full rounded-xl" />
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-3">
            {tutors.map((tutor) => (
              <FeaturedTutorCard key={tutor.id} tutor={tutor} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function FeaturedTutorCard({ tutor }: { tutor: PublicTutorCard }) {
  const [imageError, setImageError] = useState(false);
  const avatarSrc = resolveImageSrc(tutor.avatarUrl);
  const showPhoto = Boolean(avatarSrc) && !imageError;
  const rating = Number(tutor.ratingAvg || 0).toFixed(1);
  const locationText = [teachingModeLabel(tutor.teachingMode), tutor.locationCity].filter(Boolean).join(" · ");

  return (
    <article className="flex h-full flex-col gap-4 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-4 transition-colors duration-[var(--duration-base)] hover:border-[var(--surface-container-highest)]">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[var(--surface-container)]">
        {showPhoto ? (
          <Image
            alt={`Chân dung gia sư ${tutor.fullName}`}
            className="object-cover"
            fill
            onError={() => setImageError(true)}
            sizes="(min-width: 768px) 30vw, 100vw"
            src={avatarSrc}
            unoptimized
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[var(--primary-fixed)]">
            <span className="font-headline text-4xl font-semibold text-[var(--primary)]">
              {tutor.fullName.trim().charAt(0).toUpperCase() || "G"}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="truncate text-[17px] font-semibold text-[var(--on-surface)]">{tutor.fullName}</h3>
          {tutor.verified ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--primary)]">
              <Icon className="text-[15px]" name="verified" />
              Đã xác minh
            </span>
          ) : null}
        </div>

        <p className="line-clamp-2 text-sm leading-5 text-[var(--on-surface-variant)]">
          {tutor.headline || tutor.bioExcerpt || "Gia sư đồng hành 1-kèm-1 theo lộ trình cá nhân."}
        </p>

        <div className="flex items-center gap-1.5 pt-1 text-sm">
          <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent)]" fill="currentColor" viewBox="0 0 20 20">
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 00.95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.368 2.448a1 1 0 00-.364 1.118l1.287 3.957c.3.921-.755 1.688-1.54 1.118l-3.368-2.448a1 1 0 00-1.175 0l-3.368 2.448c-.784.57-1.838-.197-1.539-1.118l1.287-3.957a1 1 0 00-.364-1.118L2.063 9.384c-.783-.57-.38-1.81.588-1.81h4.162a1 1 0 00.95-.69l1.286-3.957z" />
          </svg>
          <span className="font-medium tabular-nums text-[var(--on-surface)]">{rating}</span>
          <span className="tabular-nums text-[var(--on-surface-variant)]">({tutor.totalSessions} buổi đã dạy)</span>
        </div>

        <p className="text-sm text-[var(--on-surface-variant)]">{locationText}</p>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--outline-variant)] pt-3">
        <span className="text-[17px] font-semibold tabular-nums text-[var(--on-surface)]">{formatMoney(tutor.hourlyRate)}</span>
        <Link
          className="text-sm font-medium text-[var(--primary)] underline-offset-4 transition-colors hover:text-[var(--primary-container)] hover:underline"
          href={`/tutors/${tutor.id}`}
        >
          Xem lịch
        </Link>
      </div>
    </article>
  );
}
