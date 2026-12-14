"use client";

import { useEffect, useState, type ReactNode } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { FeedbackState, PageHeader, Skeleton } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { getLearningOverview, type LearnerCapability, type LearningOverview } from "@/lib/learning-api";
import { selectLearner, useSelectedLearner } from "@/lib/selected-learner";
import type { DashboardSection } from "@/lib/workspace-nav";

const OWN_CAPABILITIES: LearnerCapability[] = ["lessons:view", "lessons:manage", "records:view", "payments:view", "payments:manage"];

/** Renders its content only when the viewed learner grants the capability. */
export function Can({ children, overview, permission }: { children: ReactNode; overview: LearningOverview; permission: LearnerCapability }) {
  return overview.capabilities.includes(permission) ? <>{children}</> : null;
}

/**
 * The frame every Learning Workspace page shares: it loads the learner's data,
 * and offers a learner switcher when the account can see more than one.
 */
export function LearningPage({
  actions,
  active,
  children,
  description,
  title,
}: {
  actions?: (overview: LearningOverview) => ReactNode;
  active: DashboardSection;
  children: (overview: LearningOverview) => ReactNode;
  description: string;
  title: string;
}) {
  const [overview, setOverview] = useState<LearningOverview | null>(null);
  const learnerId = useSelectedLearner();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return; // the shell redirects to the login page
    let current = true;
    getLearningOverview(token, learnerId)
      .then((result) => {
        if (!current) return;
        // With no lesson yet there is no learner record: the account is its own learner.
        setOverview(result.learner ? result : { ...result, capabilities: [...OWN_CAPABILITIES] });
        setError("");
      })
      .catch((requestError) => {
        if (!current) return;
        // The link to the chosen learner may have just been removed.
        if (learnerId) {
          setOverview(null);
          selectLearner(undefined);
          return;
        }
        setError(requestError instanceof Error ? requestError.message : "Không thể tải dữ liệu.");
      });
    return () => {
      current = false;
    };
  }, [learnerId, attempt]);

  return (
    <RoleDashboardShell active={active} role="student">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader actions={overview ? actions?.(overview) : undefined} description={description} title={title} />

        {overview && overview.learners.length > 1 ? (
          <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
            Đang xem người học
            <select
              className="rounded-lg border border-[var(--outline-variant)] bg-white px-3 py-2"
              onChange={(event) => selectLearner(event.target.value)}
              value={overview.learner?.id ?? ""}
            >
              {overview.learners.map((learner) => (
                <option key={learner.id} value={learner.id}>
                  {learner.fullName}
                  {learner.isSelf ? " (bạn)" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {error ? (
          <FeedbackState actionLabel="Thử lại" description={error} onAction={() => setAttempt((value) => value + 1)} title="Không thể tải dữ liệu" tone="error" />
        ) : overview ? (
          children(overview)
        ) : (
          <div className="grid gap-4" role="status" aria-label="Đang tải">
            <Skeleton className="h-28" />
            <Skeleton className="h-48" />
          </div>
        )}
      </div>
    </RoleDashboardShell>
  );
}
