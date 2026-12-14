"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui";
import type { PublicTutorCard } from "@/lib/discovery-api";
import { getTutorReviews, type Review } from "@/lib/review-api";

type Quote = Review & { tutorName: string };

/** Shows only reviews that students actually wrote; renders nothing when there are none. */
export function ReviewSection({ tutors }: { tutors: PublicTutorCard[] }) {
  const [quotes, setQuotes] = useState<Quote[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      tutors.map((tutor) =>
        getTutorReviews(tutor.id)
          .then((reviews) => reviews.map((review) => ({ ...review, tutorName: tutor.fullName })))
          .catch(() => [] as Quote[]),
      ),
    ).then((groups) => {
      if (cancelled) return;
      const written = groups.flat().filter((review) => review.comment?.trim());
      setQuotes(written.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3));
    });
    return () => {
      cancelled = true;
    };
  }, [tutors]);

  if (!quotes.length) return null;

  return (
    <section className="pt-[var(--home-section)]">
      <div className="home-container">
        <h2 className="home-title">Học viên nói gì sau buổi học</h2>
        <ul className="mt-10 grid gap-5 md:grid-cols-3">
          {quotes.map((quote) => (
            <li className="home-lift flex flex-col gap-4 rounded-[var(--home-radius)] border border-[var(--outline-variant)] bg-white p-6" key={quote.id}>
              <p aria-label={`${quote.rating} trên 5 sao`} className="flex text-[var(--home-gold)]" role="img">
                {Array.from({ length: 5 }, (_, i) => (
                  <Icon className="!text-[20px]" fill={i < quote.rating} key={i} name="star" />
                ))}
              </p>
              <blockquote className="font-headline text-lg leading-7">“{quote.comment}”</blockquote>
              <p className="mt-auto text-sm text-[var(--on-surface-variant)]">
                {quote.student.fullName} · học với{" "}
                <Link className="font-medium text-[var(--primary)] hover:underline" href={`/tutors/${quote.tutorProfileId}`}>
                  {quote.tutorName}
                </Link>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
