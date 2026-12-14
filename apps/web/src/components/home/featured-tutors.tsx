"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Icon, Skeleton } from "@/components/ui";
import type { PublicTeachingMode, PublicTutorCard } from "@/lib/discovery-api";
import { Reveal } from "./reveal";
import { API_ORIGIN } from "@/lib/config";

const modeLabels: Record<PublicTeachingMode, string> = { ONLINE: "Online", OFFLINE: "Trực tiếp", BOTH: "Online & Trực tiếp" };

function formatMoney(value: string | null) {
  const amount = Number(value || 0);
  return amount ? `${new Intl.NumberFormat("vi-VN").format(amount)}đ` : "Liên hệ";
}

export function FeaturedTutors({ loading, tutors }: { loading: boolean; tutors: PublicTutorCard[] }) {
  return (
    <section className="py-[var(--home-section)]" id="featured-tutors">
      <div className="home-container">
        <Reveal className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="home-title">Gia sư nổi bật</h2>
          <Link className="group inline-flex min-h-6 items-center gap-1.5 text-[15px] font-semibold text-[var(--primary)]" href="/tutors">
            Xem tất cả gia sư
            <Icon className="!text-[20px] transition-transform group-hover:translate-x-1" name="arrow_forward" />
          </Link>
        </Reveal>

        {loading ? (
          <div aria-label="Đang tải danh sách gia sư" className="mt-10 grid gap-6 md:grid-cols-3" role="status">
            {[0, 1, 2].map((i) => (
              <Skeleton className="h-[420px] w-full rounded-[var(--home-radius)]" key={i} />
            ))}
          </div>
        ) : tutors.length ? (
          <ul className="mt-10 grid gap-6 md:grid-cols-3">
            {tutors.map((tutor, index) => (
              <li key={tutor.id}>
                <Reveal className="h-full" delay={index * 100}>
                  <TutorTile tutor={tutor} />
                </Reveal>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-10 rounded-[var(--home-radius)] border border-[var(--outline-variant)] bg-white p-8 text-center text-[var(--on-surface-variant)]">
            Chưa tải được danh sách. Bạn có thể{" "}
            <Link className="font-semibold text-[var(--primary)] underline" href="/tutors">
              mở trang tìm gia sư
            </Link>
            .
          </p>
        )}
      </div>
    </section>
  );
}

function TutorTile({ tutor }: { tutor: PublicTutorCard }) {
  const [imageError, setImageError] = useState(false);
  const source = tutor.avatarUrl?.startsWith("/uploads/") ? `${API_ORIGIN}${tutor.avatarUrl}` : tutor.avatarUrl;
  const rating = Number(tutor.ratingAvg || 0);
  const subjects = [...new Set(tutor.subjects.map((item) => item.subject.name))].slice(0, 3);

  return (
    <article className="home-lift group relative flex h-full flex-col overflow-hidden rounded-[var(--home-radius)] border border-[var(--outline-variant)] bg-white">
      <div className="relative aspect-[4/3] overflow-hidden bg-[linear-gradient(140deg,#1b4332,#2d6a4f)]">
        {source && !imageError ? (
          <Image
            alt={`Chân dung gia sư ${tutor.fullName}`}
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            fill
            onError={() => setImageError(true)}
            sizes="(min-width: 768px) 30vw, 100vw"
            src={source}
            unoptimized
          />
        ) : (
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center font-headline text-7xl font-semibold text-white/90 transition-transform duration-500 group-hover:scale-110">
            {tutor.fullName.trim().split(/\s+/).at(-1)?.charAt(0).toUpperCase() ?? "G"}
          </span>
        )}
        {tutor.verified ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
            <Icon className="!text-[15px]" fill name="verified" />
            Đã xác minh
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-headline text-xl font-semibold">{tutor.fullName}</h3>
          {rating > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums">
              <Icon className="!text-[18px] text-[var(--home-gold)]" fill label="Điểm đánh giá" name="star" />
              {rating.toFixed(1)}
            </span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-sm leading-6 text-[var(--on-surface-variant)]">
          {tutor.headline || tutor.bioExcerpt || "Gia sư đồng hành 1-kèm-1 theo lộ trình cá nhân."}
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {subjects.map((name) => (
            <li className="rounded-full bg-[var(--surface-container)] px-2.5 py-1 text-xs font-medium" key={name}>
              {name}
            </li>
          ))}
        </ul>
        <p className="text-sm text-[var(--on-surface-variant)]">
          {[modeLabels[tutor.teachingMode], tutor.locationCity, tutor.totalSessions ? `${tutor.totalSessions} buổi đã dạy` : ""].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--outline-variant)] pt-4">
          <p className="text-lg font-semibold tabular-nums">
            {formatMoney(tutor.hourlyRate)}
            {Number(tutor.hourlyRate) ? <span className="text-sm font-normal text-[var(--on-surface-variant)]"> / giờ</span> : null}
          </p>
          {/* The stretched pseudo-element makes the whole card clickable. */}
          <Link
            aria-label={`Xem lịch của ${tutor.fullName}`}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-fixed)] px-4 py-2 text-sm font-semibold text-[var(--primary)] transition-colors after:absolute after:inset-0 group-hover:bg-[var(--primary)] group-hover:text-white"
            href={`/tutors/${tutor.id}`}
          >
            Xem lịch
          </Link>
        </div>
      </div>
    </article>
  );
}
