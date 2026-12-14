"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PublicShell } from "./public-shell";
import type { BookingTeachingMode } from "@/lib/booking-api";
import {
  getPublicTutor,
  getPublicTutorAvailability,
  PublicTutorDetail,
  TutorAvailabilitySlot,
} from "@/lib/discovery-api";
import { createBooking } from "@/lib/booking-api";
import {
  createReview,
  getEligibleReviewBookings,
  getTutorReviews,
  type EligibleReviewBooking,
  type Review,
} from "@/lib/review-api";
import { useAuthStore } from "@/lib/auth-store";
import { useHasMounted } from "@/lib/use-has-mounted";
import { Button, Dialog, FeedbackState, Icon, Skeleton } from "@/components/ui";
import { API_ORIGIN } from "@/lib/config";

type DetailState = "loading" | "ready" | "not-found" | "error";

function resolveImageSrc(src?: string | null) {
  if (!src) return "";
  if (src.startsWith("/uploads/")) return `${API_ORIGIN}${src}`;
  return src;
}

function formatMoney(value: string | null) {
  const amount = Number(value || 0);
  if (!amount) return "Liên hệ";
  return new Intl.NumberFormat("vi-VN").format(amount) + "đ";
}

function teachingModeLabel(mode: string) {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "Trực tiếp";
  return "Online & Trực tiếp";
}

const levelLabels: Record<string, string> = {
  PRIMARY: "Tiểu học",
  LOWER_SECONDARY: "Cấp 2",
  HIGH_SCHOOL: "Cấp 3",
  UNIVERSITY: "Đại học",
  BASIC: "Cơ bản",
  INTERMEDIATE: "Trung cấp",
  ADVANCED: "Nâng cao",
  EXAM_PREP: "Luyện thi",
};

function documentLabel(type: string) {
  const labels: Record<string, string> = {
    NATIONAL_ID_FRONT: "CCCD mặt trước",
    NATIONAL_ID_BACK: "CCCD mặt sau",
    DEGREE: "Bằng cấp",
    CERTIFICATE: "Chứng chỉ",
    BACKGROUND_CHECK: "Xác minh lý lịch",
    OTHER: "Tài liệu khác",
  };
  return labels[type] || type;
}

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function weekStart(date = new Date()) {
  const vnDate = new Date(date.getTime() + VN_OFFSET_MS);
  const vnStart = new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate()));
  const day = vnStart.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  vnStart.setUTCDate(vnStart.getUTCDate() + offset);
  return new Date(vnStart.getTime() - VN_OFFSET_MS);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function vnDateParts(date: Date) {
  const vnDate = new Date(date.getTime() + VN_OFFSET_MS);
  return {
    year: vnDate.getUTCFullYear(),
    month: vnDate.getUTCMonth() + 1,
    day: vnDate.getUTCDate(),
  };
}

function vnDateKey(date: Date) {
  const { year, month, day } = vnDateParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatVnDate(date: Date, options?: Intl.DateTimeFormatOptions) {
  return date.toLocaleDateString("vi-VN", { timeZone: VN_TIME_ZONE, ...options });
}

function formatVnTime(date: Date) {
  return date.toLocaleTimeString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

function calcSlotsHours(selectedSlots: TutorAvailabilitySlot[]) {
  return selectedSlots.reduce((sum, slot) => {
    const startsAt = new Date(slot.startsAt);
    const endsAt = new Date(slot.endsAt);
    return sum + Math.max(0, (endsAt.getTime() - startsAt.getTime()) / 3_600_000);
  }, 0);
}

export function TutorDetailScreen({ id }: { id: string }) {
  const hasMounted = useHasMounted();
  const [forcedState, setForcedState] = useState<DetailState | null>(null);
  const [state, setState] = useState<DetailState>("loading");
  const [tutor, setTutor] = useState<PublicTutorDetail | null>(null);
  const [slots, setSlots] = useState<TutorAvailabilitySlot[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [eligibleBookings, setEligibleBookings] = useState<EligibleReviewBooking[]>([]);
  const [selectedSlotIds, setSelectedSlotIds] = useState<string[]>([]);
  const [showBookingConfirm, setShowBookingConfirm] = useState(false);
  const [createdBookingId, setCreatedBookingId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedTeachingMode, setSelectedTeachingMode] = useState<Exclude<BookingTeachingMode, "BOTH">>("ONLINE");
  const [studentNote, setStudentNote] = useState("");
  const [selectedReviewBookingId, setSelectedReviewBookingId] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [activeTab, setActiveTab] = useState<"intro" | "availability" | "reviews">("intro");
  const [week, setWeek] = useState(() => weekStart());
  const hasCheckedInitialNextWeekRef = useRef(false);
  const [error, setError] = useState("");
  const [bookingMessage, setBookingMessage] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");
  const [isBooking, setIsBooking] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const auth = useAuthStore();
  const effectiveState = forcedState && forcedState !== "ready" ? forcedState : state;

  const selectedSlots = useMemo(
    () =>
      slots
        .filter((slot) => selectedSlotIds.includes(slot.id))
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [selectedSlotIds, slots],
  );

  useEffect(() => {
    const stateParam = new URLSearchParams(window.location.search).get("state") as DetailState | null;
    queueMicrotask(() => {
      setForcedState(stateParam);
      if (stateParam && stateParam !== "ready") {
        setState(stateParam);
      }
    });
  }, []);

  async function handleCreateBooking() {
    if (!selectedSlotIds.length) return;
    if (!auth.token) {
      window.location.href = `/auth/login?next=${encodeURIComponent(`/tutors/${id}`)}`;
      return;
    }
    if (auth.user?.role !== "STUDENT") {
      setBookingMessage("Chỉ tài khoản học sinh mới có thể đặt lịch.");
      return;
    }

    setIsBooking(true);
    setBookingMessage("");
    setCreatedBookingId("");
    try {
      const createdBookings = [];
      const trimmedNote = studentNote.trim() || undefined;
      for (const slotId of selectedSlotIds) {
        const booking = await createBooking(auth.token, slotId, selectedTeachingMode, trimmedNote, selectedSubjectId || undefined);
        createdBookings.push(booking);
      }
      setBookingMessage(
        createdBookings.length === 1
          ? "Đã gửi yêu cầu đặt lịch. Gia sư cần xác nhận trước khi bạn thanh toán."
          : `Đã gửi ${createdBookings.length} yêu cầu đặt lịch. Gia sư cần xác nhận từng buổi trước khi bạn thanh toán.`,
      );
      setCreatedBookingId(createdBookings[0]?.id || "");
      setSelectedSlotIds([]);
      setStudentNote("");
      setShowBookingConfirm(false);
      const availability = await getPublicTutorAvailability(id, week.toISOString());
      setSlots(availability.slots);
    } catch (requestError) {
      setBookingMessage(requestError instanceof Error ? requestError.message : "Không thể đặt lịch.");
    } finally {
      setIsBooking(false);
    }
  }

  useEffect(() => {
    if (!hasMounted) {
      return;
    }

    if (forcedState && forcedState !== "ready") {
      return;
    }

    queueMicrotask(() => {
      setState("loading");
      setError("");
    });

    Promise.all([getPublicTutor(id), getPublicTutorAvailability(id, week.toISOString()), getTutorReviews(id)])
      .then(async ([profile, availability, tutorReviews]) => {
        const resolvedSlots = availability.slots;
        const now = new Date();
        const hasBookableInWeek = resolvedSlots.some(
          (slot) => slot.isAvailable && !slot.isBooked && new Date(slot.startsAt) > now,
        );

        if (!hasCheckedInitialNextWeekRef.current) {
          hasCheckedInitialNextWeekRef.current = true;
          if (!hasBookableInWeek && week.getTime() === weekStart().getTime()) {
            const nextWeek = addDays(week, 7);
            const nextAvailability = await getPublicTutorAvailability(id, nextWeek.toISOString()).catch(() => null);
            const hasBookableNextWeek = nextAvailability?.slots.some(
              (slot) => slot.isAvailable && !slot.isBooked && new Date(slot.startsAt) > now,
            );
            if (nextAvailability && hasBookableNextWeek) {
              setTutor(profile);
              setSlots(nextAvailability.slots);
              setReviews(tutorReviews);
              setAvatarFailed(false);
              setState("ready");
              setWeek(nextWeek);
              return;
            }
          }
        }

        setTutor(profile);
        setSlots(resolvedSlots);
        setReviews(tutorReviews);
        setAvatarFailed(false);
        setState("ready");
      })
      .catch((requestError: Error) => {
        setError(requestError.message);
        setState(requestError.message.toLowerCase().includes("not found") ? "not-found" : "error");
      });
  }, [forcedState, hasMounted, id, week]);

  useEffect(() => {
    queueMicrotask(() => {
      if (tutor?.teachingMode === "OFFLINE") {
        setSelectedTeachingMode("OFFLINE");
      }

      if (tutor?.teachingMode === "ONLINE") {
        setSelectedTeachingMode("ONLINE");
      }
    });
  }, [tutor?.teachingMode]);

  useEffect(() => {
    if (!auth.token || auth.user?.role !== "STUDENT") {
      queueMicrotask(() => setEligibleBookings([]));
      return;
    }

    getEligibleReviewBookings(auth.token, id)
      .then((bookings) => {
        setEligibleBookings(bookings);
        setSelectedReviewBookingId(bookings[0]?.id || "");
      })
      .catch(() => setEligibleBookings([]));
  }, [auth.token, auth.user?.role, id]);

  async function handleCreateReview() {
    if (!auth.token || !selectedReviewBookingId) return;

    setIsReviewing(true);
    setReviewMessage("");

    try {
      await createReview(auth.token, {
        bookingId: selectedReviewBookingId,
        rating: reviewRating,
        comment: reviewComment,
      });
      setReviewComment("");
      setReviewRating(5);
      setReviewMessage("Cảm ơn bạn đã gửi đánh giá.");
      const [updatedReviews, updatedEligible] = await Promise.all([
        getTutorReviews(id),
        getEligibleReviewBookings(auth.token, id),
      ]);
      setReviews(updatedReviews);
      setEligibleBookings(updatedEligible);
      setSelectedReviewBookingId(updatedEligible[0]?.id || "");
    } catch (requestError) {
      setReviewMessage(requestError instanceof Error ? requestError.message : "Không thể gửi đánh giá.");
    } finally {
      setIsReviewing(false);
    }
  }

  const location = useMemo(() => {
    if (!tutor) return "";
    return [tutor.locationDistrict, tutor.locationCity].filter(Boolean).join(", ");
  }, [tutor]);

  if (!hasMounted) {
    return (
      <PublicShell>
        <main className="mx-auto w-full max-w-[1280px] px-5 py-10 sm:px-8 lg:px-20">
          <DetailSkeleton />
        </main>
      </PublicShell>
    );
  }

  const primarySubject = tutor?.subjects[0]?.subject.name;
  const avatarSrc = resolveImageSrc(tutor?.avatarUrl);
  const showAvatarPhoto = Boolean(avatarSrc) && !avatarFailed;

  return (
    <PublicShell>
      <main className="mx-auto w-full max-w-[1280px] px-5 pb-28 pt-8 sm:px-8 lg:px-20 lg:pb-16">
        <nav aria-label="Đường dẫn" className="mb-8 flex flex-wrap items-center gap-2 text-sm text-[var(--on-surface-variant)]">
          <Link className="transition-colors hover:text-[var(--primary)]" href="/tutors">
            Tìm gia sư
          </Link>
          {primarySubject ? (
            <>
              <span aria-hidden="true">/</span>
              <Link className="transition-colors hover:text-[var(--primary)]" href={`/tutors?q=${encodeURIComponent(primarySubject)}`}>
                {primarySubject}
              </Link>
            </>
          ) : null}
          {tutor ? (
            <>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-[var(--on-surface)]">{tutor.fullName}</span>
            </>
          ) : null}
        </nav>

        {effectiveState === "loading" ? <DetailSkeleton /> : null}
        {effectiveState === "error" ? <StatePanel icon="cloud_off" message={error || "Vui lòng thử lại sau."} title="Không tải được hồ sơ" /> : null}
        {effectiveState === "not-found" ? (
          <StatePanel
            icon="person_off"
            message="Hồ sơ có thể chưa được duyệt, đã tạm ẩn hoặc đường dẫn không chính xác."
            title="Không tìm thấy gia sư"
          />
        ) : null}

        {effectiveState === "ready" && tutor ? (
          <>
            <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[65fr_35fr] lg:gap-12">
              <div className="flex min-w-0 flex-col gap-10">
                <section className="flex flex-col gap-6 sm:flex-row sm:items-center">
                  <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)]">
                    {showAvatarPhoto ? (
                      <Image
                        alt={`Chân dung gia sư ${tutor.fullName}`}
                        className="object-cover"
                        fill
                        onError={() => setAvatarFailed(true)}
                        sizes="112px"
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

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <h1 className="font-headline text-[28px] font-semibold leading-tight text-[var(--on-surface)] sm:text-[34px]">
                        {tutor.fullName}
                      </h1>
                      {tutor.verified ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-fixed)] px-3 py-1 text-xs font-medium text-[var(--primary)]">
                          <Icon className="text-[15px]" name="verified" />
                          Đã xác minh danh tính & bằng cấp
                        </span>
                      ) : null}
                    </div>

                    {tutor.headline ? (
                      <p className="text-base font-medium text-[var(--on-surface)]">{tutor.headline}</p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] text-[var(--on-surface)]">
                      <span className="inline-flex items-center gap-1">
                        <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent)]" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 00.95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.368 2.448a1 1 0 00-.364 1.118l1.287 3.957c.3.921-.755 1.688-1.54 1.118l-3.368-2.448a1 1 0 00-1.175 0l-3.368 2.448c-.784.57-1.838-.197-1.539-1.118l1.287-3.957a1 1 0 00-.364-1.118L2.063 9.384c-.783-.57-.38-1.81.588-1.81h4.162a1 1 0 00.95-.69l1.286-3.957z" />
                        </svg>
                        <span className="font-medium tabular-nums">{Number(tutor.ratingAvg).toFixed(1)}</span>
                      </span>
                      <span aria-hidden="true" className="text-[var(--on-surface-variant)]">·</span>
                      <span className="tabular-nums text-[var(--on-surface-variant)]">{reviews.length} đánh giá</span>
                      <span aria-hidden="true" className="text-[var(--on-surface-variant)]">·</span>
                      <span className="tabular-nums text-[var(--on-surface-variant)]">{tutor.totalSessions} buổi đã dạy</span>
                    </div>

                    <div className="flex items-center gap-1.5 text-sm text-[var(--on-surface-variant)]">
                      <Icon className="text-[16px]" name="location_on" />
                      <span>
                        {[location || "Toàn quốc", teachingModeLabel(tutor.teachingMode)].join(" · ")}
                      </span>
                    </div>
                  </div>
                </section>

                <div aria-label="Thông tin hồ sơ gia sư" className="flex items-center gap-8 border-b border-[var(--outline-variant)]" role="tablist">
                  <a
                    aria-selected={activeTab === "intro"}
                    className={[
                      "-mb-px border-b-2 pb-2.5 text-[15px] font-medium transition-colors",
                      activeTab === "intro"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]",
                    ].join(" ")}
                    href="#intro-section"
                    onClick={() => setActiveTab("intro")}
                    role="tab"
                  >
                    Giới thiệu
                  </a>
                  <a
                    aria-selected={activeTab === "availability"}
                    className={[
                      "-mb-px border-b-2 pb-2.5 text-[15px] font-medium transition-colors",
                      activeTab === "availability"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]",
                    ].join(" ")}
                    href="#availability"
                    onClick={() => setActiveTab("availability")}
                    role="tab"
                  >
                    Lịch rảnh
                  </a>
                  <a
                    aria-selected={activeTab === "reviews"}
                    className={[
                      "-mb-px border-b-2 pb-2.5 text-[15px] font-medium transition-colors",
                      activeTab === "reviews"
                        ? "border-[var(--primary)] text-[var(--primary)]"
                        : "border-transparent text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]",
                    ].join(" ")}
                    href="#reviews-section"
                    onClick={() => setActiveTab("reviews")}
                    role="tab"
                  >
                    Đánh giá ({reviews.length})
                  </a>
                </div>

                <section className="flex flex-col gap-6" id="intro-section">
                  <div className="flex flex-col gap-3">
                    <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">Giới thiệu</h2>
                    <p className="max-w-prose whitespace-pre-line text-[17px] leading-7 text-[var(--on-surface-variant)]">
                      {tutor.bio || tutor.bioExcerpt || "Gia sư chưa cập nhật phần giới thiệu chi tiết."}
                    </p>
                  </div>

                  <dl className="divide-y divide-[var(--outline-variant)] border-y border-[var(--outline-variant)]">
                    <div className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-3">
                      <dt className="text-sm font-medium text-[var(--on-surface-variant)]">Môn giảng dạy & Cấp học</dt>
                      <dd className="text-[15px] text-[var(--on-surface)] sm:col-span-2">
                        {tutor.subjects.length
                          ? tutor.subjects.map((item) => `${item.subject.name} (${levelLabels[item.level] || item.level})`).join(" · ")
                          : "Chưa cập nhật môn học"}
                      </dd>
                    </div>
                    <div className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-3">
                      <dt className="text-sm font-medium text-[var(--on-surface-variant)]">Hồ sơ & Chứng chỉ xác minh</dt>
                      <dd className="text-[15px] text-[var(--on-surface)] sm:col-span-2">
                        {tutor.verifiedDocuments.length
                          ? tutor.verifiedDocuments.map((doc) => documentLabel(doc.type)).join(" · ")
                          : tutor.verified
                            ? "Đã kiểm duyệt hồ sơ tại TutorConnect"
                            : "Đang cập nhật"}
                      </dd>
                    </div>
                    <div className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-3">
                      <dt className="text-sm font-medium text-[var(--on-surface-variant)]">Kinh nghiệm</dt>
                      <dd className="text-[15px] text-[var(--on-surface)] sm:col-span-2">
                        {tutor.experienceYears ? `${tutor.experienceYears} năm giảng dạy` : "Gia sư mới"} · {tutor.totalSessions} buổi đã dạy trên nền tảng
                      </dd>
                    </div>
                    {tutor.introVideoUrl ? (
                      <div className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-3">
                        <dt className="text-sm font-medium text-[var(--on-surface-variant)]">Video giới thiệu</dt>
                        <dd className="text-[15px] sm:col-span-2">
                          <a
                            className="inline-flex items-center gap-1.5 font-medium text-[var(--primary)] underline-offset-4 hover:underline"
                            href={tutor.introVideoUrl}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <Icon className="text-[18px]" name="play_circle" />
                            Xem video giới thiệu của gia sư
                          </a>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                <section className="flex flex-col gap-4 pt-2" id="availability">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-baseline">
                    <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">Lịch rảnh trong tuần</h2>
                    <span className="text-sm text-[var(--on-surface-variant)]">Múi giờ Việt Nam (GMT+7)</span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2">
                    <button
                      aria-label="Tuần trước"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--primary)]"
                      onClick={() => {
                        hasCheckedInitialNextWeekRef.current = true;
                        setSelectedSlotIds([]);
                        setWeek((current) => addDays(current, -7));
                      }}
                      type="button"
                    >
                      <Icon name="chevron_left" />
                    </button>
                    <span className="text-sm font-medium tabular-nums text-[var(--on-surface)]">
                      {formatVnDate(week)} – {formatVnDate(addDays(week, 6))}
                    </span>
                    <button
                      aria-label="Tuần sau"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--primary)]"
                      onClick={() => {
                        hasCheckedInitialNextWeekRef.current = true;
                        setSelectedSlotIds([]);
                        setWeek((current) => addDays(current, 7));
                      }}
                      type="button"
                    >
                      <Icon name="chevron_right" />
                    </button>
                  </div>

                  <AvailabilityGrid selectedSlotIds={selectedSlotIds} setSelectedSlotIds={setSelectedSlotIds} slots={slots} week={week} />
                </section>

                <ReviewsSection
                  authRole={auth.user?.role}
                  eligibleBookings={eligibleBookings}
                  isReviewing={isReviewing}
                  onCreateReview={handleCreateReview}
                  reviewComment={reviewComment}
                  reviewMessage={reviewMessage}
                  reviewRating={reviewRating}
                  reviews={reviews}
                  selectedReviewBookingId={selectedReviewBookingId}
                  setReviewComment={setReviewComment}
                  setReviewRating={setReviewRating}
                  setSelectedReviewBookingId={setSelectedReviewBookingId}
                  tutor={tutor}
                />
              </div>

              <aside className="lg:sticky lg:top-24">
                <BookingPanel
                  bookingMessage={bookingMessage}
                  createdBookingId={createdBookingId}
                  isBooking={isBooking}
                  onOpenConfirm={() => {
                    setBookingMessage("");
                    setShowBookingConfirm(true);
                  }}
                  selectedSlotIds={selectedSlotIds}
                  selectedSlots={selectedSlots}
                  selectedTeachingMode={selectedTeachingMode}
                  setSelectedTeachingMode={setSelectedTeachingMode}
                  setStudentNote={setStudentNote}
                  studentNote={studentNote}
                  tutor={tutor}
                />
              </aside>
            </div>

            <MobileBookingBar
              isBooking={isBooking}
              onOpenConfirm={() => {
                    setBookingMessage("");
                    setShowBookingConfirm(true);
                  }}
              selectedCount={selectedSlotIds.length}
              tutor={tutor}
            />
          </>
        ) : null}
      </main>

      {showBookingConfirm && tutor && selectedSlots.length ? (
        <BookingConfirmModal
          onSubjectChange={setSelectedSubjectId}
          subjectId={selectedSubjectId}
          busy={isBooking}
          mode={selectedTeachingMode}
          error={bookingMessage}
          onCancel={() => setShowBookingConfirm(false)}
          onConfirm={handleCreateBooking}
          slots={selectedSlots}
          studentNote={studentNote}
          tutor={tutor}
        />
      ) : null}
    </PublicShell>
  );
}

function ReviewsSection({
  authRole,
  eligibleBookings,
  isReviewing,
  onCreateReview,
  reviewComment,
  reviewMessage,
  reviewRating,
  reviews,
  selectedReviewBookingId,
  setReviewComment,
  setReviewRating,
  setSelectedReviewBookingId,
  tutor,
}: {
  authRole?: string;
  eligibleBookings: EligibleReviewBooking[];
  isReviewing: boolean;
  onCreateReview: () => void;
  reviewComment: string;
  reviewMessage: string;
  reviewRating: number;
  reviews: Review[];
  selectedReviewBookingId: string;
  setReviewComment: (value: string) => void;
  setReviewRating: (value: number) => void;
  setSelectedReviewBookingId: (value: string) => void;
  tutor: PublicTutorDetail;
}) {
  return (
    <section className="flex flex-col gap-4 pt-2" id="reviews-section">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">
          Đánh giá từ học viên ({reviews.length})
        </h2>
        {reviews.length > 3 ? (
          <Link className="text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href={`/tutors/${tutor.id}/reviews`}>
            Xem tất cả đánh giá →
          </Link>
        ) : null}
      </div>

      {reviews.length ? (
        <div className="divide-y divide-[var(--outline-variant)] border-y border-[var(--outline-variant)]">
          {reviews.slice(0, 4).map((review) => (
            <article className="flex flex-col gap-2 py-5" key={review.id}>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--outline-variant)] bg-[var(--surface-container)] text-xs font-medium text-[var(--on-surface)]">
                    {review.student.fullName.trim().slice(0, 2).toUpperCase() || "HV"}
                  </span>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-[var(--on-surface)]">{review.student.fullName}</span>
                    <span className="text-xs text-[var(--on-surface-variant)]">
                      {new Date(review.createdAt).toLocaleDateString("vi-VN")}
                    </span>
                  </div>
                </div>
                <div aria-label={`${review.rating} trên 5 sao`} className="flex items-center gap-0.5 text-sm text-[var(--accent)]">
                  {"★".repeat(review.rating)}
                  <span className="text-[var(--outline-variant)]">{"★".repeat(5 - review.rating)}</span>
                </div>
              </div>
              {review.comment ? <p className="text-[15px] leading-6 text-[var(--on-surface-variant)]">{review.comment}</p> : null}
            </article>
          ))}
        </div>
      ) : (
        <FeedbackState
          className="min-h-40"
          description="Gia sư chưa có đánh giá công khai. Bạn vẫn có thể dựa vào xác minh hồ sơ, môn học và lịch rảnh để ra quyết định."
          title="Chưa có đánh giá"
          tone="empty"
        />
      )}

      {authRole === "STUDENT" && eligibleBookings.length ? (
        <div className="mt-2 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
          <h3 className="text-base font-semibold text-[var(--on-surface)]">Gửi đánh giá sau buổi học</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
            <select
              className="min-h-10 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
              onChange={(event) => setSelectedReviewBookingId(event.target.value)}
              value={selectedReviewBookingId}
            >
              {eligibleBookings.map((booking) => (
                <option key={booking.id} value={booking.id}>
                  {new Date(booking.startsAt).toLocaleDateString("vi-VN")} ·{" "}
                  {new Date(booking.startsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                </option>
              ))}
            </select>
            <select
              className="min-h-10 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
              onChange={(event) => setReviewRating(Number(event.target.value))}
              value={reviewRating}
            >
              {[5, 4, 3, 2, 1].map((rating) => (
                <option key={rating} value={rating}>
                  {rating} sao
                </option>
              ))}
            </select>
          </div>
          <textarea
            className="mt-3 min-h-24 w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
            maxLength={1000}
            onChange={(event) => setReviewComment(event.target.value)}
            placeholder="Chia sẻ trải nghiệm học của bạn..."
            value={reviewComment}
          />
          <Button className="mt-3 rounded-full" disabled={!selectedReviewBookingId} isLoading={isReviewing} onClick={onCreateReview}>
            Gửi đánh giá
          </Button>
          {reviewMessage ? <p className="mt-2 text-sm text-[var(--on-surface-variant)]">{reviewMessage}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function BookingPanel({
  bookingMessage,
  createdBookingId,
  isBooking,
  onOpenConfirm,
  selectedSlotIds,
  selectedSlots,
  selectedTeachingMode,
  setSelectedTeachingMode,
  setStudentNote,
  studentNote,
  tutor,
}: {
  bookingMessage: string;
  createdBookingId: string;
  isBooking: boolean;
  onOpenConfirm: () => void;
  selectedSlotIds: string[];
  selectedSlots: TutorAvailabilitySlot[];
  selectedTeachingMode: Exclude<BookingTeachingMode, "BOTH">;
  setSelectedTeachingMode: (mode: Exclude<BookingTeachingMode, "BOTH">) => void;
  setStudentNote: (note: string) => void;
  studentNote: string;
  tutor: PublicTutorDetail;
}) {
  const hours = calcSlotsHours(selectedSlots);
  const tuition = Math.round(Number(tutor.hourlyRate || 0) * hours);

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6">
      <div className="flex items-baseline justify-between gap-2 border-b border-[var(--outline-variant)] pb-4">
        <div className="flex items-baseline gap-1">
          <span className="font-headline text-[26px] font-semibold tabular-nums text-[var(--on-surface)]">
            {formatMoney(tutor.hourlyRate)}
          </span>
          {tutor.hourlyRate ? <span className="text-sm text-[var(--on-surface-variant)]">/ giờ</span> : null}
        </div>
        <span className="text-xs text-[var(--on-surface-variant)]">
          {selectedSlotIds.length ? `${selectedSlotIds.length} lịch đã chọn` : "Chọn lịch bên trái"}
        </span>
      </div>

      <LessonModeSelector mode={selectedTeachingMode} onChange={setSelectedTeachingMode} tutorMode={tutor.teachingMode} />

      <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface)] p-4">
        <span className="text-xs font-medium text-[var(--on-surface-variant)]">Khung giờ đã chọn</span>
        {selectedSlots.length ? (
          <div className="space-y-1">
            {selectedSlots.map((slot) => {
              const startsAt = new Date(slot.startsAt);
              const endsAt = new Date(slot.endsAt);
              return (
                <p className="text-sm font-medium tabular-nums text-[var(--on-surface)]" key={slot.id}>
                  {formatVnDate(startsAt, { weekday: "short", day: "2-digit", month: "2-digit" })},{" "}
                  {formatVnTime(startsAt)} – {formatVnTime(endsAt)}
                </p>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[var(--on-surface-variant)]">Chọn một hoặc nhiều khung giờ trong lịch tuần.</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-[var(--on-surface-variant)]" htmlFor="student-booking-note">
          Ghi chú cho gia sư (không bắt buộc)
        </label>
        <textarea
          className="min-h-[76px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none transition-colors placeholder:text-[var(--on-surface-variant)]/70 focus:border-[var(--primary)]"
          id="student-booking-note"
          maxLength={500}
          onChange={(event) => setStudentNote(event.target.value)}
          placeholder="Ví dụ: Cần ôn phần hình học không gian lớp 11..."
          value={studentNote}
        />
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--outline-variant)] pt-4">
        <div className="flex items-center justify-between gap-2 text-sm text-[var(--on-surface-variant)]">
          <span>Học phí buổi học ({hours ? `${Number(hours.toFixed(1))} giờ` : "0 giờ"})</span>
          <span className="tabular-nums text-[var(--on-surface)]">{formatMoney(String(tuition))}</span>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-[var(--outline-variant)] pt-3 text-[17px] font-semibold text-[var(--on-surface)]">
          <span>Tổng cộng</span>
          <span className="tabular-nums text-[var(--primary)]">{formatMoney(String(tuition))}</span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <button
          className="inline-flex w-full items-center justify-center rounded-full bg-[var(--primary)] px-6 py-3 text-[15px] font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)] disabled:opacity-45"
          disabled={!selectedSlotIds.length || isBooking}
          onClick={onOpenConfirm}
          type="button"
        >
          {isBooking
            ? "Đang gửi yêu cầu..."
            : selectedSlotIds.length > 1
              ? `Gửi ${selectedSlotIds.length} yêu cầu đặt lịch`
              : "Gửi yêu cầu đặt lịch"}
        </button>
        <Link
          className="inline-flex w-full items-center justify-center rounded-full border border-[var(--outline-variant)] bg-transparent px-6 py-2.5 text-sm font-medium text-[var(--on-surface)] transition-colors hover:border-[var(--primary)]"
          href="/messages"
        >
          Nhắn tin trao đổi trước
        </Link>
      </div>

      {bookingMessage ? (
        <p className="rounded-lg bg-[var(--surface-container)] p-3 text-sm text-[var(--on-surface)]">
          {bookingMessage}
          {createdBookingId ? (
            <>
              <Link className="ml-2 font-medium text-[var(--primary)] underline-offset-4 hover:underline" href={`/bookings/${createdBookingId}`}>
                Xem lịch học
              </Link>
              <Link className="ml-3 font-medium text-[var(--primary)] underline-offset-4 hover:underline" href="/dashboard">
                Mở Góc học tập
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      <p className="text-center text-xs leading-5 text-[var(--on-surface-variant)]">
        Thanh toán chỉ được xử lý khi gia sư xác nhận lịch. Học phí đã bao gồm toàn bộ chi phí nền tảng.
      </p>
    </div>
  );
}

function MobileBookingBar({
  isBooking,
  onOpenConfirm,
  selectedCount,
  tutor,
}: {
  isBooking: boolean;
  onOpenConfirm: () => void;
  selectedCount: number;
  tutor: PublicTutorDetail;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]/95 px-4 py-3 backdrop-blur-xs lg:hidden">
      <div className="mx-auto flex max-w-[560px] items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[var(--on-surface-variant)]">Học phí</p>
          <p className="truncate text-lg font-semibold tabular-nums text-[var(--primary)]">{formatMoney(tutor.hourlyRate)}/giờ</p>
        </div>
        {selectedCount ? (
          <Button className="rounded-full" disabled={isBooking} isLoading={isBooking} onClick={onOpenConfirm}>
            Đặt {selectedCount} lịch
          </Button>
        ) : (
          <a
            className="inline-flex min-h-10 items-center justify-center rounded-full bg-[var(--primary)] px-5 py-2 text-sm font-medium text-[var(--on-primary)]"
            href="#availability"
          >
            Xem lịch
          </a>
        )}
      </div>
    </div>
  );
}

function BookingConfirmModal({
  error,
  busy,
  mode,
  onCancel,
  onConfirm,
  onSubjectChange,
  slots,
  studentNote,
  subjectId,
  tutor,
}: {
  error: string;
  onSubjectChange: (value: string) => void;
  subjectId: string;
  busy: boolean;
  mode: Exclude<BookingTeachingMode, "BOTH">;
  onCancel: () => void;
  onConfirm: () => void;
  slots: TutorAvailabilitySlot[];
  studentNote: string;
  tutor: PublicTutorDetail;
}) {
  const hourlyRate = Number(tutor.hourlyRate || 0);
  const orderedSlots = [...slots].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const durationHours = calcSlotsHours(orderedSlots);
  const tuition = Math.round(hourlyRate * durationHours);

  return (
    <Dialog
      className="max-w-lg"
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      description="Gia sư sẽ xác nhận trước khi học viên thanh toán."
      onClose={onCancel}
      open
      title="Xác nhận đặt lịch"
    >
      <div className="space-y-4 p-6">
        <div>
          <p className="text-xs font-medium uppercase text-[var(--on-surface-variant)]">Gia sư</p>
          <p className="mt-1 text-lg font-semibold text-[var(--on-surface)]">{tutor.fullName}</p>
          <p className="text-sm text-[var(--on-surface-variant)]">{teachingModeLabel(mode)}</p>
        </div>
        {tutor.subjects.length ? (
          <label className="block text-sm font-medium">
            Môn học
            <select className="mt-1 w-full rounded-lg border border-[var(--outline-variant)] bg-white px-3 py-2" onChange={(event) => onSubjectChange(event.target.value)} value={subjectId}>
              <option value="">Trao đổi với gia sư sau</option>
              {[...new Map(tutor.subjects.map((item) => [item.subject.id, item.subject.name]))].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl bg-[var(--surface)] p-4">
          {orderedSlots.map((slot) => {
            const startsAt = new Date(slot.startsAt);
            const endsAt = new Date(slot.endsAt);

            return (
              <div className="rounded-lg border border-[var(--outline-variant)] bg-white px-3 py-2" key={slot.id}>
                <p className="text-sm font-medium text-[var(--on-surface)]">
                  {formatVnDate(startsAt, { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}
                </p>
                <p className="mt-0.5 text-sm tabular-nums text-[var(--on-surface-variant)]">
                  {formatVnTime(startsAt)} – {formatVnTime(endsAt)}
                </p>
              </div>
            );
          })}
        </div>
        {studentNote.trim() ? (
          <div className="rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] p-3 text-sm">
            <p className="text-xs font-medium text-[var(--on-surface-variant)]">Ghi chú gửi gia sư</p>
            <p className="mt-1 text-[var(--on-surface)]">{studentNote.trim()}</p>
          </div>
        ) : null}
        <div className="space-y-2 rounded-xl border border-[var(--outline-variant)] p-4 text-sm">
          <SummaryRow label="Số buổi đã chọn" value={`${orderedSlots.length} buổi`} />
          <SummaryRow label="Tổng thời lượng" value={`${Number(durationHours.toFixed(1))} giờ`} />
          <hr className="border-[var(--outline-variant)]" />
          <SummaryRow strong label="Tổng học phí" value={formatMoney(String(tuition))} />
        </div>
        <p className="rounded-lg bg-[var(--surface-container)] p-3 text-xs leading-5 text-[var(--on-surface-variant)]">
          Gia sư cần xác nhận trước khi bạn thanh toán. Học phí được giữ an toàn cho đến khi buổi học hoàn thành.
        </p>
      </div>
      {error ? (
        <p className="bg-[var(--error-container)] px-4 py-3 text-sm font-medium text-[var(--error)]" role="alert">
          {error}
        </p>
      ) : null}
      <footer className="grid grid-cols-2 gap-3 border-t border-[var(--outline-variant)] bg-[var(--surface)] p-4">
        <Button className="rounded-full" disabled={busy} onClick={onCancel} variant="outline">
          Hủy
        </Button>
        <Button className="rounded-full" isLoading={busy} onClick={onConfirm}>
          Gửi yêu cầu
        </Button>
      </footer>
    </Dialog>
  );
}

function SummaryRow({ label, strong = false, value }: { label: string; strong?: boolean; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-semibold text-[var(--on-surface)]" : "text-[var(--on-surface-variant)]"}>{label}</span>
      <span className={strong ? "text-lg font-semibold tabular-nums text-[var(--primary)]" : "font-medium tabular-nums text-[var(--on-surface)]"}>
        {value}
      </span>
    </div>
  );
}

function AvailabilityGrid({
  selectedSlotIds,
  setSelectedSlotIds,
  slots,
  week,
}: {
  selectedSlotIds: string[];
  setSelectedSlotIds: (ids: string[]) => void;
  slots: TutorAvailabilitySlot[];
  week: Date;
}) {
  const days = Array.from({ length: 7 }).map((_, index) => addDays(week, index));

  function slotsForDay(day: Date) {
    const targetKey = vnDateKey(day);
    return slots
      .filter((slot) => vnDateKey(new Date(slot.startsAt)) === targetKey)
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }

  function toggleSlot(slotId: string) {
    setSelectedSlotIds(
      selectedSlotIds.includes(slotId)
        ? selectedSlotIds.filter((id) => id !== slotId)
        : [...selectedSlotIds, slotId],
    );
  }

  function timeRange(slot: TutorAvailabilitySlot) {
    const startsAt = new Date(slot.startsAt);
    const endsAt = new Date(slot.endsAt);
    return `${formatVnTime(startsAt)} – ${formatVnTime(endsAt)}`;
  }

  return (
    <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
        {days.map((day, index) => {
          const daySlots = slotsForDay(day);
          const parts = vnDateParts(day);

          return (
            <div className="flex min-w-0 flex-col gap-1.5" key={day.toISOString()}>
              <div className="border-b border-[var(--outline-variant)] pb-1.5 text-center text-xs font-medium text-[var(--on-surface-variant)]">
                <div>{["T2", "T3", "T4", "T5", "T6", "T7", "CN"][index]}</div>
                <div className="tabular-nums text-[var(--on-surface)]">{parts.day}/{parts.month}</div>
              </div>
              {daySlots.length ? (
                daySlots.map((slot) => (
                  <SlotButton
                    key={slot.id}
                    selected={selectedSlotIds.includes(slot.id)}
                    slot={slot}
                    timeRange={timeRange(slot)}
                    toggleSlot={toggleSlot}
                  />
                ))
              ) : (
                <div className="flex min-h-9 items-center justify-center rounded border border-dashed border-[var(--outline-variant)] text-xs text-[var(--outline)]">
                  --
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-4 border-t border-[var(--outline-variant)] pt-3 text-xs text-[var(--on-surface-variant)]">
        <Legend className="border border-[var(--outline-variant)] bg-[var(--surface)]" label="Còn trống" />
        <Legend className="bg-[var(--primary)]" label="Đã chọn" />
        <Legend className="bg-[var(--surface-container)] line-through" label="Đã đặt" />
      </div>
    </div>
  );
}

function SlotButton({
  selected,
  slot,
  timeRange,
  toggleSlot,
}: {
  selected: boolean;
  slot: TutorAvailabilitySlot;
  timeRange: string;
  toggleSlot: (slotId: string) => void;
}) {
  const disabled = slot.isBooked || !slot.isAvailable;
  const startsAt = new Date(slot.startsAt);
  const startLabel = formatVnTime(startsAt);

  return (
    <button
      aria-label={timeRange}
      aria-pressed={selected}
      className={[
        "rounded border px-2 py-1.5 text-xs font-medium tabular-nums transition-colors duration-[var(--duration-base)] focus:outline-none focus-visible:shadow-[var(--focus-ring)]",
        selected
          ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]"
          : disabled
            ? "cursor-not-allowed border-[var(--outline-variant)] bg-[var(--surface-container)] text-[var(--on-surface-variant)] line-through opacity-75"
            : "border-[var(--outline-variant)] bg-[var(--surface)] text-[var(--on-surface)] hover:border-[var(--primary)] hover:text-[var(--primary)]",
      ].join(" ")}
      disabled={disabled}
      onClick={() => toggleSlot(slot.id)}
      title={timeRange}
      type="button"
    >
      {startLabel}
    </button>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-3.5 w-3.5 rounded ${className}`} />
      {label}
    </span>
  );
}

function LessonModeSelector({
  mode,
  onChange,
  tutorMode,
}: {
  mode: Exclude<BookingTeachingMode, "BOTH">;
  onChange: (mode: Exclude<BookingTeachingMode, "BOTH">) => void;
  tutorMode: BookingTeachingMode;
}) {
  const supportsOnline = tutorMode === "ONLINE" || tutorMode === "BOTH";
  const supportsOffline = tutorMode === "OFFLINE" || tutorMode === "BOTH";

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-[var(--on-surface-variant)]">Hình thức học</span>
      <div className="grid grid-cols-2 gap-2">
        <ModeButton active={mode === "ONLINE"} disabled={!supportsOnline} icon="videocam" label="Online" onClick={() => onChange("ONLINE")} />
        <ModeButton active={mode === "OFFLINE"} disabled={!supportsOffline} icon="location_on" label="Trực tiếp" onClick={() => onChange("OFFLINE")} />
      </div>
    </div>
  );
}

function ModeButton({
  active,
  disabled,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  icon: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className={[
        "flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
        active
          ? "border-[var(--primary)] bg-[var(--primary-fixed)] text-[var(--primary)]"
          : "border-[var(--outline-variant)] bg-[var(--surface)] text-[var(--on-surface-variant)] hover:border-[var(--primary)]",
      ].join(" ")}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      <Icon className="text-[18px]" name={icon} />
      {label}
    </button>
  );
}

function DetailSkeleton() {
  return (
    <div aria-label="Đang tải hồ sơ gia sư" className="grid grid-cols-1 gap-10 lg:grid-cols-[65fr_35fr]" role="status">
      <div className="space-y-6">
        <div className="flex items-center gap-6">
          <Skeleton className="h-28 w-28 rounded-2xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
        <Skeleton className="h-48 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
      <Skeleton className="h-[460px] w-full rounded-2xl" />
    </div>
  );
}

function StatePanel({ icon, title, message }: { icon: string; title: string; message: string }) {
  return (
    <FeedbackState
      action={
        <Link
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-[var(--on-primary)]"
          href="/tutors"
        >
          Về danh sách gia sư
        </Link>
      }
      description={message}
      icon={icon}
      title={title}
      tone={title.includes("Không tải") ? "error" : "not-found"}
    />
  );
}
