"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PublicShell } from "./public-shell";
import {
  getPublicTutorAvailability,
  PublicSubjectLevel,
  PublicTeachingMode,
  PublicTutorCard,
  searchPublicTutors,
  TutorAvailabilitySlot,
  TutorSearchSort,
} from "@/lib/discovery-api";
import { getSubjects, Subject } from "@/lib/tutor-api";
import { matchesSearchTokens, normalizeSearchText, searchTokens } from "@/lib/search-text";
import { Badge, FeedbackState, Icon, Skeleton } from "@/components/ui";

type ScreenState = "loading" | "ready" | "empty" | "error";

const API_ASSET_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/api\/v1\/?$/, "");
const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function nextVnWeekStartIso(now = new Date()) {
  const vnDate = new Date(now.getTime() + VN_OFFSET_MS);
  const vnStart = new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate()));
  const day = vnStart.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  vnStart.setUTCDate(vnStart.getUTCDate() + offset + 7);
  return new Date(vnStart.getTime() - VN_OFFSET_MS).toISOString();
}

function resolveImageSrc(src?: string | null) {
  if (!src) return "";
  if (src.startsWith("/uploads/")) return `${API_ASSET_ORIGIN}${src}`;
  return src;
}

const levelLabels: Record<PublicSubjectLevel, string> = {
  PRIMARY: "Tiểu học",
  LOWER_SECONDARY: "Cấp 2",
  HIGH_SCHOOL: "Cấp 3",
  UNIVERSITY: "Đại học",
  BASIC: "Cơ bản",
  INTERMEDIATE: "Trung cấp",
  ADVANCED: "Nâng cao",
  EXAM_PREP: "Luyện thi",
};

const sortLabels: Record<TutorSearchSort, string> = {
  RELEVANCE: "Phù hợp nhất",
  RATING_DESC: "Đánh giá cao nhất",
  PRICE_ASC: "Học phí: Thấp đến cao",
  PRICE_DESC: "Học phí: Cao đến thấp",
  NEWEST: "Mới nhất",
};

const CITY_OPTIONS = ["Hà Nội", "TP.HCM", "Đà Nẵng", "Cần Thơ", "Hải Phòng"];

function formatMoney(value: string | null) {
  const amount = Number(value || 0);
  if (!amount) return "Liên hệ";
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
}

function teachingModeLabel(mode: PublicTeachingMode) {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "Trực tiếp";
  return "Online & Trực tiếp";
}

function priceRangeFromParams(minPrice: string, maxPrice: string) {
  if (!minPrice && maxPrice === "250000") return "under-250";
  if (minPrice === "250000" && maxPrice === "350000") return "250-350";
  if (minPrice === "350000" && !maxPrice) return "over-350";
  if (minPrice || maxPrice) return "custom";
  return "";
}

function priceParamsFromRange(range: string, fallbackMin: string, fallbackMax: string) {
  if (range === "under-250") return { minPrice: "", maxPrice: "250000" };
  if (range === "250-350") return { minPrice: "250000", maxPrice: "350000" };
  if (range === "over-350") return { minPrice: "350000", maxPrice: "" };
  if (range === "custom") return { minPrice: fallbackMin, maxPrice: fallbackMax };
  return { minPrice: "", maxPrice: "" };
}

export function TutorSearchScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const forcedState = searchParams.get("state") as ScreenState | null;
  const [state, setState] = useState<ScreenState>("loading");
  const [items, setItems] = useState<PublicTutorCard[]>([]);
  const [availabilityPreview, setAvailabilityPreview] = useState<Record<string, TutorAvailabilitySlot[]>>({});
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState("");

  const query = searchParams.get("q") || "";
  const subjectId = searchParams.get("subjectId") || "";
  const level = (searchParams.get("level") as PublicSubjectLevel | null) || "";
  const city = searchParams.get("city") || "";
  const teachingMode = (searchParams.get("teachingMode") as PublicTeachingMode | null) || "";
  const minPrice = searchParams.get("minPrice") || "";
  const maxPrice = searchParams.get("maxPrice") || "";
  const sort = (searchParams.get("sort") as TutorSearchSort | null) || "RELEVANCE";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const priceRange = priceRangeFromParams(minPrice, maxPrice);
  const effectiveState = forcedState && forcedState !== "ready" ? forcedState : state;

  useEffect(() => {
    getSubjects().then(setSubjects).catch(() => setSubjects([]));
  }, []);

  useEffect(() => {
    if (forcedState && forcedState !== "ready") {
      return;
    }

    let cancelled = false;

    queueMicrotask(() => {
      setState("loading");
      setError("");
    });

    searchPublicTutors({
      q: query,
      subjectId,
      level: level || undefined,
      city,
      teachingMode: teachingMode || undefined,
      minPrice,
      maxPrice,
      sort,
      page: String(page),
      pageSize: "20",
    })
      .then((result) => {
        if (cancelled) return;

        setItems(result.items);
        setTotal(result.total);
        setTotalPages(Math.max(1, result.totalPages || 1));
        setState(result.items.length ? "ready" : "empty");
        setAvailabilityPreview({});

        const previewTutors = result.items.slice(0, 8);
        if (!previewTutors.length) return;

        Promise.allSettled(
          previewTutors.map(async (tutor) => {
            const now = new Date();
            const availability = await getPublicTutorAvailability(tutor.id);
            const futureSlots = availability.slots.filter(
              (slot) => slot.isAvailable && !slot.isBooked && new Date(slot.startsAt) >= now,
            );

            if (futureSlots.length < 3) {
              const nextWeekAvailability = await getPublicTutorAvailability(
                tutor.id,
                nextVnWeekStartIso(now),
              ).catch(() => null);
              if (nextWeekAvailability?.slots.length) {
                const seen = new Set(futureSlots.map((slot) => slot.id));
                for (const slot of nextWeekAvailability.slots) {
                  if (slot.isAvailable && !slot.isBooked && new Date(slot.startsAt) >= now && !seen.has(slot.id)) {
                    futureSlots.push(slot);
                  }
                }
              }
            }

            const slots = futureSlots
              .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
              .slice(0, 3);

            return [tutor.id, slots] as const;
          }),
        ).then((results) => {
          if (cancelled) return;

          setAvailabilityPreview(
            results.reduce<Record<string, TutorAvailabilitySlot[]>>((acc, item) => {
              if (item.status === "fulfilled") {
                const [tutorId, slots] = item.value;
                acc[tutorId] = slots;
              }
              return acc;
            }, {}),
          );
        });
      })
      .catch((requestError: Error) => {
        if (cancelled) return;

        setError(requestError.message);
        setState("error");
      });

    return () => {
      cancelled = true;
    };
  }, [city, forcedState, level, maxPrice, minPrice, page, query, sort, subjectId, teachingMode]);

  const selectedSubject = subjects.find((subject) => subject.id === subjectId);
  const activeFilters = useMemo(
    () =>
      [
        query ? `Từ khóa: ${query}` : "",
        subjectId ? `Môn: ${selectedSubject?.name || "Đã chọn"}` : "",
        level ? `Cấp học: ${levelLabels[level]}` : "",
        city ? `Khu vực: ${city}` : "",
        teachingMode ? teachingModeLabel(teachingMode) : "",
        minPrice ? `Từ ${formatMoney(minPrice)}/giờ` : "",
        maxPrice ? `Đến ${formatMoney(maxPrice)}/giờ` : "",
      ].filter(Boolean),
    [city, level, maxPrice, minPrice, query, selectedSubject?.name, subjectId, teachingMode],
  );

  function pushParams(next: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    Object.entries(next).forEach(([key, value]) => {
      if (value && value.trim()) {
        params.set(key, value.trim());
      }
    });
    const qs = params.toString();
    router.push(qs ? `/tutors?${qs}` : "/tutors");
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const chosenRange = formData.get("priceRange")?.toString() || "";
    const resolvedPrices = priceParamsFromRange(chosenRange, minPrice, maxPrice);

    pushParams({
      q: formData.get("q")?.toString(),
      subjectId: formData.get("subjectId")?.toString(),
      level: formData.get("level")?.toString(),
      city: formData.get("city")?.toString(),
      teachingMode: formData.get("teachingMode")?.toString(),
      minPrice: resolvedPrices.minPrice,
      maxPrice: resolvedPrices.maxPrice,
      sort: formData.get("sort")?.toString(),
    });
  }

  function goToPage(nextPage: number) {
    pushParams({
      q: query,
      subjectId,
      level,
      city,
      teachingMode,
      minPrice,
      maxPrice,
      sort,
      page: nextPage > 1 ? String(nextPage) : undefined,
    });
  }

  const cityChoices = useMemo(() => {
    if (!city || CITY_OPTIONS.includes(city)) return CITY_OPTIONS;
    return [city, ...CITY_OPTIONS];
  }, [city]);

  return (
    <PublicShell>
      <section
        aria-label="Bộ lọc tìm kiếm gia sư"
        className="sticky top-[72px] z-20 border-b border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]"
      >
        <form
          className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-5 py-3 sm:px-8 lg:px-20"
          key={`${query}|${subjectId}|${level}|${city}|${teachingMode}|${priceRange}|${sort}`}
          onSubmit={handleFilterSubmit}
        >
          <div className="flex flex-wrap items-center gap-2">
            <SearchSuggestField query={query} subjects={subjects} tutors={items} />

            <select
              aria-label="Môn học"
              className={filterSelectClass}
              defaultValue={subjectId}
              name="subjectId"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">Môn học</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Cấp học"
              className={filterSelectClass}
              defaultValue={level}
              name="level"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">Cấp học</option>
              <option value="PRIMARY">Tiểu học</option>
              <option value="LOWER_SECONDARY">Cấp 2</option>
              <option value="HIGH_SCHOOL">Cấp 3</option>
              <option value="UNIVERSITY">Đại học</option>
              <option value="EXAM_PREP">Luyện thi</option>
            </select>

            <select
              aria-label="Hình thức học"
              className={filterSelectClass}
              defaultValue={teachingMode}
              name="teachingMode"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">Hình thức</option>
              <option value="ONLINE">Online</option>
              <option value="OFFLINE">Trực tiếp</option>
              <option value="BOTH">Online & Trực tiếp</option>
            </select>

            <select
              aria-label="Khu vực"
              className={filterSelectClass}
              defaultValue={city}
              name="city"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">Khu vực</option>
              {cityChoices.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>

            <select
              aria-label="Mức học phí"
              className={filterSelectClass}
              defaultValue={priceRange}
              name="priceRange"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">Mức học phí</option>
              <option value="under-250">Dưới 250.000đ</option>
              <option value="250-350">250.000đ – 350.000đ</option>
              <option value="over-350">Trên 350.000đ</option>
              {priceRange === "custom" ? (
                <option value="custom">
                  {minPrice ? formatMoney(minPrice) : "0đ"} – {maxPrice ? formatMoney(maxPrice) : "Không giới hạn"}
                </option>
              ) : null}
            </select>
          </div>

          <div className="ml-auto flex shrink-0 items-center justify-between gap-3">
            <span className="whitespace-nowrap text-xs font-medium tabular-nums text-[var(--on-surface-variant)] sm:text-sm">
              {effectiveState === "ready" ? `${total} gia sư phù hợp` : effectiveState === "loading" ? "Đang tìm..." : "0 gia sư"}
            </span>
            <select
              aria-label="Sắp xếp kết quả"
              className="cursor-pointer rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
              defaultValue={sort}
              name="sort"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              {(Object.keys(sortLabels) as TutorSearchSort[]).map((value) => (
                <option key={value} value={value}>
                  Sắp xếp: {sortLabels[value]}
                </option>
              ))}
            </select>
          </div>
        </form>
      </section>

      <main className="mx-auto flex w-full max-w-[1160px] flex-1 flex-col gap-6 px-5 py-10 sm:px-8 lg:py-12">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline text-3xl font-semibold tracking-tight text-[var(--on-surface)] lg:text-4xl">
            Danh sách gia sư đã xác minh
          </h1>
          <p className="max-w-prose text-[15px] leading-6 text-[var(--on-surface-variant)]">
            So sánh kinh nghiệm giảng dạy, lịch trống thực tế và học phí công khai theo từng giờ học.
          </p>
        </div>

        {activeFilters.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[var(--on-surface-variant)]">Đang lọc:</span>
            {activeFilters.map((filter) => (
              <Badge key={filter} tone="neutral">
                {filter}
              </Badge>
            ))}
            <Link className="ml-1 text-xs font-medium text-[var(--primary)] underline-offset-4 hover:underline" href="/tutors">
              Xóa bộ lọc
            </Link>
          </div>
        ) : null}

        {effectiveState === "loading" ? <SearchSkeleton /> : null}
        {effectiveState === "error" ? <ErrorState message={error} /> : null}
        {effectiveState === "empty" ? <EmptyState /> : null}
        {effectiveState === "ready" ? (
          <>
            <div className="flex flex-col gap-5">
              {items.map((tutor) => (
                <TutorCard key={tutor.id} slots={availabilityPreview[tutor.id] || []} tutor={tutor} />
              ))}
            </div>

            {totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-[var(--outline-variant)] pt-6">
                <span className="text-sm tabular-nums text-[var(--on-surface-variant)]">
                  Trang {page} / {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    className="inline-flex items-center justify-center rounded-full border border-[var(--outline-variant)] bg-white px-4 py-2 text-sm font-medium text-[var(--on-surface)] transition hover:border-[var(--primary)] disabled:opacity-40"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                    type="button"
                  >
                    Trang trước
                  </button>
                  <button
                    className="inline-flex items-center justify-center rounded-full border border-[var(--outline-variant)] bg-white px-4 py-2 text-sm font-medium text-[var(--on-surface)] transition hover:border-[var(--primary)] disabled:opacity-40"
                    disabled={page >= totalPages}
                    onClick={() => goToPage(page + 1)}
                    type="button"
                  >
                    Trang sau
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </main>
    </PublicShell>
  );
}

const filterSelectClass =
  "shrink-0 cursor-pointer rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--on-surface)] outline-none transition-colors focus:border-[var(--primary)]";

type SearchSuggestion = {
  label: string;
  meta: string;
  value: string;
};

function SearchSuggestField({
  query,
  subjects,
  tutors,
}: {
  query: string;
  subjects: Subject[];
  tutors: PublicTutorCard[];
}) {
  const [value, setValue] = useState(query);
  const [isOpen, setIsOpen] = useState(false);

  const suggestions = useMemo(() => {
    const tokens = searchTokens(value);
    const candidates = buildSearchSuggestions(subjects, tutors);

    if (!tokens.length) {
      return candidates.slice(0, 6);
    }

    return candidates
      .filter((suggestion) => matchesSearchTokens(`${suggestion.label} ${suggestion.meta}`, tokens))
      .slice(0, 6);
  }, [subjects, tutors, value]);

  return (
    <div className="relative w-full min-w-[170px] sm:w-[200px]">
      <Icon
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[18px] text-[var(--on-surface-variant)]"
        name="search"
      />
      <input
        aria-label="Tìm theo môn học, tên gia sư"
        autoComplete="off"
        className="w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] py-1.5 pl-8 pr-7 text-sm text-[var(--on-surface)] outline-none transition-colors placeholder:text-[var(--on-surface-variant)]/75 focus:border-[var(--primary)]"
        name="q"
        onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
        onChange={(event) => {
          setValue(event.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        placeholder="Tìm môn học, tên gia sư..."
        type="search"
        value={value}
      />
      {value ? (
        <button
          aria-label="Xóa từ khóa"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--outline)] hover:text-[var(--primary)]"
          onClick={() => setValue("")}
          type="button"
        >
          <Icon className="text-[16px]" name="close" />
        </button>
      ) : null}

      {isOpen && suggestions.length ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 min-w-[260px] overflow-hidden rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] shadow-[var(--shadow-popover)]">
          <div className="border-b border-[var(--outline-variant)] px-3 py-2 text-xs font-medium text-[var(--on-surface-variant)]">
            Gợi ý tìm kiếm
          </div>
          {suggestions.map((suggestion) => (
            <button
              className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--surface)] focus:bg-[var(--surface)] focus:outline-none"
              key={`${suggestion.meta}-${suggestion.value}`}
              onMouseDown={(event) => {
                event.preventDefault();
                const form = event.currentTarget.closest("form");
                setValue(suggestion.value);
                setIsOpen(false);
                window.setTimeout(() => form?.requestSubmit(), 0);
              }}
              type="button"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--primary)]">
                <Icon className="text-[18px]" name={suggestionIcon(suggestion.meta)} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-[var(--on-surface)]">{suggestion.label}</span>
                <span className="block truncate text-xs text-[var(--on-surface-variant)]">{suggestion.meta}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function buildSearchSuggestions(subjects: Subject[], tutors: PublicTutorCard[]) {
  const seen = new Set<string>();
  const suggestions: SearchSuggestion[] = [];

  function add(label: string | null | undefined, meta: string, value = label || "") {
    const normalized = normalizeSearchText(value);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    suggestions.push({ label: label || value, meta, value });
  }

  tutors.forEach((tutor) => {
    add(tutor.fullName, "Gia sư");
    add(tutor.headline, "Tiêu đề hồ sơ");
    add([tutor.locationDistrict, tutor.locationCity].filter(Boolean).join(", "), "Khu vực");
    tutor.subjects.forEach((item) => add(item.subject.name, "Môn học"));
  });

  subjects.forEach((subject) => add(subject.name, "Môn học"));
  ["Toán", "Tiếng Anh", "IELTS", "Online", "Hà Nội", "TP.HCM"].forEach((keyword) =>
    add(keyword, "Từ khóa phổ biến"),
  );

  return suggestions;
}

function suggestionIcon(meta: string) {
  if (meta === "Gia sư") return "person_search";
  if (meta === "Môn học") return "menu_book";
  if (meta === "Khu vực") return "location_on";
  return "search";
}

function TutorCard({ slots, tutor }: { slots: TutorAvailabilitySlot[]; tutor: PublicTutorCard }) {
  const [imageFailed, setImageFailed] = useState(false);
  const avatarSrc = resolveImageSrc(tutor.avatarUrl);
  const showPhoto = Boolean(avatarSrc) && !imageFailed;
  const location = [tutor.locationDistrict, tutor.locationCity].filter(Boolean).join(", ");
  const modeAndLocation = [teachingModeLabel(tutor.teachingMode), location].filter(Boolean).join(" · ");
  const visibleSubjects = tutor.subjects.slice(0, 3);
  const extraSubjects = Math.max(0, tutor.subjects.length - visibleSubjects.length);
  const rating = Number(tutor.ratingAvg || 0).toFixed(1);
  const availableSlots = slots.slice(0, 3);

  return (
    <article className="flex flex-col items-stretch gap-6 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6 transition-colors duration-[var(--duration-base)] hover:border-[var(--surface-container-highest)] lg:flex-row">
      <div className="flex w-full shrink-0 flex-row items-center gap-4 lg:w-[140px] lg:flex-col lg:items-start lg:gap-2">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] lg:h-[140px] lg:w-[140px]">
          {showPhoto ? (
            <Image
              alt={`Chân dung gia sư ${tutor.fullName}`}
              className="object-cover"
              fill
              onError={() => setImageFailed(true)}
              sizes="140px"
              src={avatarSrc}
              unoptimized
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[var(--primary-fixed)]">
              <span className="font-headline text-3xl font-semibold text-[var(--primary)]">
                {tutor.fullName.trim().charAt(0).toUpperCase() || "G"}
              </span>
            </div>
          )}
        </div>
        <span className="text-xs leading-5 text-[var(--on-surface-variant)]">{modeAndLocation}</span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Link className="hover:text-[var(--primary)]" href={`/tutors/${tutor.id}`}>
              <h2 className="text-xl font-semibold text-[var(--on-surface)]">{tutor.fullName}</h2>
            </Link>
            {tutor.verified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-fixed)] px-2.5 py-0.5 text-xs font-medium text-[var(--primary)]">
                <Icon className="text-[14px]" name="verified" />
                Đã xác minh
              </span>
            ) : null}
            <div className="inline-flex items-center gap-1 text-sm">
              <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent)]" fill="currentColor" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 00.95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.368 2.448a1 1 0 00-.364 1.118l1.287 3.957c.3.921-.755 1.688-1.54 1.118l-3.368-2.448a1 1 0 00-1.175 0l-3.368 2.448c-.784.57-1.838-.197-1.539-1.118l1.287-3.957a1 1 0 00-.364-1.118L2.063 9.384c-.783-.57-.38-1.81.588-1.81h4.162a1 1 0 00.95-.69l1.286-3.957z" />
              </svg>
              <span className="font-medium tabular-nums text-[var(--on-surface)]">{rating}</span>
              <span className="tabular-nums text-[var(--on-surface-variant)]">({tutor.totalSessions} buổi đã dạy)</span>
            </div>
          </div>

          <p className="text-[17px] font-medium text-[var(--on-surface)]">
            {tutor.headline || "Gia sư đồng hành 1-kèm-1"}
            {tutor.experienceYears ? ` · ${tutor.experienceYears} năm kinh nghiệm` : ""}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {visibleSubjects.length ? (
              visibleSubjects.map((item) => (
                <span
                  className="rounded border border-[var(--outline-variant)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--on-surface-variant)]"
                  key={item.id}
                >
                  {item.subject.name} · {levelLabels[item.level] || item.level}
                </span>
              ))
            ) : (
              <span className="rounded border border-[var(--outline-variant)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--on-surface-variant)]">
                Đang cập nhật môn học
              </span>
            )}
            {extraSubjects ? (
              <span className="rounded border border-[var(--outline-variant)] bg-[var(--surface-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--on-surface)]">
                +{extraSubjects} môn
              </span>
            ) : null}
          </div>
        </div>

        <p className="line-clamp-2 text-[15px] leading-6 text-[var(--on-surface-variant)]">
          {tutor.bioExcerpt || "Xem hồ sơ để kiểm tra môn giảng dạy, bằng cấp xác minh và lịch trống chi tiết."}
        </p>
      </div>

      <div className="flex shrink-0 flex-col justify-between gap-4 border-t border-[var(--outline-variant)] pt-4 lg:w-[240px] lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <div>
          <div className="flex items-baseline gap-1">
            <span className="text-xl font-semibold tabular-nums text-[var(--on-surface)]">{formatMoney(tutor.hourlyRate)}</span>
            {tutor.hourlyRate ? <span className="text-sm text-[var(--on-surface-variant)]">/ giờ</span> : null}
          </div>

          <div className="mt-4 flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--on-surface-variant)]">Lịch rảnh gần nhất</span>
            {availableSlots.length ? (
              <div className="flex flex-wrap gap-1.5">
                {availableSlots.map((slot) => (
                  <Link
                    className="rounded border border-[var(--outline-variant)] bg-[var(--surface)] px-2 py-1 text-xs font-medium tabular-nums text-[var(--on-surface)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    href={`/tutors/${tutor.id}#availability`}
                    key={slot.id}
                  >
                    {formatSlotChip(slot)}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-5 text-[var(--on-surface-variant)]">Xem lịch trong hồ sơ</p>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          <Link
            className="inline-flex w-full items-center justify-center rounded-full bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)]"
            href={`/tutors/${tutor.id}#availability`}
          >
            Đặt lịch học
          </Link>
          <Link
            className="py-1 text-xs font-medium text-[var(--on-surface-variant)] underline-offset-4 transition-colors hover:text-[var(--primary)] hover:underline"
            href={`/tutors/${tutor.id}`}
          >
            Xem hồ sơ chi tiết
          </Link>
        </div>
      </div>
    </article>
  );
}

function formatSlotChip(slot: TutorAvailabilitySlot) {
  const startsAt = new Date(slot.startsAt);
  const weekday = startsAt.toLocaleDateString("vi-VN", { timeZone: VN_TIME_ZONE, weekday: "short" });
  const time = startsAt.toLocaleTimeString("vi-VN", { timeZone: VN_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  return `${weekday} · ${time}`;
}

function SearchSkeleton() {
  return (
    <div aria-label="Đang tải danh sách gia sư" className="flex flex-col gap-5" role="status">
      {Array.from({ length: 3 }).map((_, index) => (
        <div
          className="flex flex-col gap-6 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6 lg:flex-row"
          key={index}
        >
          <Skeleton className="h-[140px] w-[140px] shrink-0 rounded-xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-6 w-2/5" />
            <Skeleton className="h-5 w-3/5" />
            <div className="flex gap-2">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-28" />
            </div>
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="w-full space-y-3 lg:w-[240px]">
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState() {
  return (
    <FeedbackState
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-[var(--on-primary)]"
            href="/tutors"
          >
            Xóa bộ lọc
          </Link>
          <Badge tone="info">Thử học online</Badge>
          <Badge tone="neutral">Mở rộng khu vực</Badge>
        </div>
      }
      description="Thử bỏ bớt khoảng giá, mở rộng khu vực hoặc chọn hình thức học online để có thêm lựa chọn."
      title="Chưa tìm thấy gia sư phù hợp"
      tone="not-found"
    />
  );
}

function ErrorState({ message }: { message: string }) {
  return (
    <FeedbackState
      actionLabel="Tải lại"
      description={message || "Vui lòng kiểm tra kết nối hoặc thử lại sau."}
      onAction={() => window.location.reload()}
      title="Không tải được danh sách gia sư"
      tone="error"
    />
  );
}
