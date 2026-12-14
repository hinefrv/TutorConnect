import { apiFetch, applyAuthHeaders } from "./auth-storage";
import type { PublicUser } from "./api";
import type { StatusTone } from "@/components/ui";
import { API_URL } from "@/lib/config";

export type LifecycleStage = "MEMBER" | "ENROLLING" | "STUDENT" | "ALUMNI";
export type EnrollmentStatus = "ACTIVE" | "AWAITING_PAYMENT" | "REQUESTED" | "COMPLETED" | "DECLINED" | "EXPIRED" | "CANCELLED";
export type LearnerCapability = "lessons:view" | "lessons:manage" | "records:view" | "payments:view" | "payments:manage";

export type Learner = { id: string; fullName: string; isSelf: boolean; capabilities: LearnerCapability[] };
export type LearningMe = { stage: LifecycleStage; workspaceUnlocked: boolean; learners: Learner[] };
export type EnrollmentTutor = { id: string; fullName: string; headline: string | null; avatarUrl: string | null };

export type Enrollment = {
  id: string;
  status: EnrollmentStatus;
  since: string;
  tutor: EnrollmentTutor;
  subjects: string[];
  completedSessions: number;
  upcomingSessions: number;
  nextBooking: { id: string; startsAt: string } | null;
  latestBookingId: string | null;
};

export type LearningBooking = {
  id: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  expired: boolean;
  startsAt: string;
  endsAt: string;
  teachingMode: "ONLINE" | "OFFLINE" | "BOTH";
  subject: string | null;
  cancelledBy: PublicUser["role"] | null;
  tutor: EnrollmentTutor;
  payment: { id: string; status: "PENDING" | "PAID" | "FAILED" | "CANCELLED" | "REFUNDED"; amount: string } | null;
};

export type LearningOverview = LearningMe & {
  learner: Learner | null;
  capabilities: LearnerCapability[];
  enrollments: Enrollment[];
  bookings: LearningBooking[];
};

export type ReportPeriod = "week" | "month";
type ReportText = { bookingId: string; subject: string | null; text: string };
type ReportNote = ReportText & { date: string; tutorName: string };
export type StudyReport = {
  learner: { id: string; fullName: string };
  period: ReportPeriod;
  from: string;
  to: string;
  subject: string | null;
  subjects: string[];
  totals: { scheduled: number; held: number; completed: number; cancelled: number; checkedIn: number; minutes: number; published: number };
  bySubject: Array<{ name: string; lessons: number; minutes: number }>;
  sessions: Array<{ bookingId: string; startsAt: string; subject: string | null; tutorName: string; status: LearningBooking["status"]; held: boolean; checkedIn: boolean; minutes: number; published: boolean }>;
  topics: ReportText[];
  keyKnowledge: ReportText[];
  review: ReportText[];
  exercises: ReportText[];
  tutorComments: ReportNote[];
  homework: ReportNote[];
  nextPlan: ReportNote[];
  tuition: { paid: number; pending: number; refunded: number } | null;
  work: Array<{ assignmentId: string; kind: "HOMEWORK" | "TEST"; title: string; program: string; score: number; maxScore: number; feedback: string | null }>;
};

export type TeachingStudent = Enrollment & { learner: { id: string; fullName: string } };

async function request<T>(path: string, token: string) {
  const headers = new Headers();
  await applyAuthHeaders(headers, token, "GET");
  const response = await apiFetch(`${API_URL}${path}`, { headers, credentials: "include" });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof body?.message === "string" ? body.message : "Không thể tải dữ liệu.");
  }
  return body as T;
}

export const getLearningMe = (token: string) => request<LearningMe>("/learning/me", token);
export const getLearningOverview = (token: string, learnerId?: string) =>
  request<LearningOverview>(`/learning/overview${learnerId ? `?learnerId=${encodeURIComponent(learnerId)}` : ""}`, token);
export const getStudyReport = (token: string, query: { period: ReportPeriod; date?: string; subject?: string; learnerId?: string }) =>
  request<StudyReport>(`/learning/reports?${new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => !!entry[1]))}`, token);
export const getTeachingStudents = (token: string) => request<TeachingStudent[]>("/teaching/students", token);

export const ENROLLMENT_STATUS: Record<EnrollmentStatus, { label: string; tone: StatusTone }> = {
  ACTIVE: { label: "Đang học", tone: "success" },
  AWAITING_PAYMENT: { label: "Chờ thanh toán", tone: "warning" },
  REQUESTED: { label: "Chờ gia sư xác nhận", tone: "info" },
  COMPLETED: { label: "Đã học xong", tone: "neutral" },
  DECLINED: { label: "Gia sư từ chối", tone: "danger" },
  EXPIRED: { label: "Đã quá hạn", tone: "danger" },
  CANCELLED: { label: "Đã hủy", tone: "neutral" },
};

export const STAGE_LABELS: Record<LifecycleStage, string> = {
  MEMBER: "Member",
  ENROLLING: "Đang đăng ký",
  STUDENT: "Đang học",
  ALUMNI: "Đã từng học",
};

/** Without permission to see tuition, a missing payment says nothing about it. */
export function bookingState(booking: LearningBooking, seesPayments = true): { label: string; tone: StatusTone } {
  if (booking.status === "COMPLETED") return { label: "Đã hoàn thành", tone: "success" };
  if (booking.status === "CANCELLED") {
    if (booking.cancelledBy === "TUTOR") return { label: "Gia sư đã hủy / từ chối", tone: "danger" };
    return { label: booking.payment?.status === "REFUNDED" ? "Đã hủy, đã hoàn tiền" : "Đã hủy", tone: "neutral" };
  }
  if (booking.expired) return { label: "Đã quá hạn", tone: "danger" };
  if (booking.status === "PENDING") return { label: "Chờ gia sư xác nhận", tone: "info" };
  if (!seesPayments) return { label: "Đã xác nhận", tone: "success" };
  if (booking.payment?.status === "PAID") return { label: "Đã thanh toán", tone: "success" };
  return { label: "Chờ thanh toán", tone: "warning" };
}

export function isOpenBooking(booking: LearningBooking) {
  return (booking.status === "PENDING" || booking.status === "CONFIRMED") && !booking.expired;
}

export function formatSession(startsAt: string, endsAt?: string) {
  const start = new Date(startsAt).toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return endsAt ? `${start} – ${new Date(endsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}` : start;
}
