"use client";

import { useEffect, useState } from "react";
import { searchPublicTutors, type PublicSubject, type PublicTutorCard } from "@/lib/discovery-api";
import { getSubjects } from "@/lib/tutor-api";
import { AssistantSection } from "./assistant-section";
import { FeaturedTutors } from "./featured-tutors";
import { JoinSection, ProcessSection, SubjectSection, ValueSection } from "./home-sections";
import { QuickSearch } from "./quick-search";
import { ReviewSection } from "./review-section";

/** Everything below the hero. Loads public data once and shares it between sections. */
export function HomeContent() {
  const [subjects, setSubjects] = useState<PublicSubject[]>([]);
  const [tutors, setTutors] = useState<PublicTutorCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getSubjects()
      .then((items) => !cancelled && setSubjects(items.filter((item) => item.isActive)))
      .catch(() => undefined);
    searchPublicTutors({ sort: "RATING_DESC", pageSize: "3" })
      .then((result) => !cancelled && setTutors(result.items.slice(0, 3)))
      .catch(() => undefined)
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <QuickSearch subjects={subjects} />
      <ValueSection />
      <SubjectSection subjects={subjects} />
      <FeaturedTutors loading={loading} tutors={tutors} />
      <ProcessSection />
      <ReviewSection tutors={tutors} />
      <AssistantSection />
      <JoinSection />
    </>
  );
}
