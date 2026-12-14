import { lessonRequest } from "./lesson-api";
import { API_URL } from "@/lib/config";

export type CourseState = "REGISTERED" | "ACTIVE" | "CANCELLED" | "COMPLETED";
export type CourseRole = "TUTOR" | "LEARNER" | "FOLLOWER";
export type TopicStatus = "NOT_STARTED" | "IN_PROGRESS" | "COVERED";
export type FileKind = "MATERIAL" | "LESSON_PLAN" | "ASSIGNMENT" | "SUBMISSION";

export type OutlineItem = { stage: string; title: string };

export type ProgramInput = {
  title: string;
  description: string;
  objectives: string;
  subjectId?: string;
  sessionCount: number;
  sessionMinutes: number;
  price: number;
  weekdays: number[];
  startTime: string;
  startDate: string;
  teachingMode: "ONLINE" | "OFFLINE";
  outline: OutlineItem[];
  proposedLearnerId?: string;
};

export type Program = Omit<ProgramInput, "subjectId" | "proposedLearnerId" | "teachingMode"> & {
  id: string;
  tutorProfileId: string;
  tutorName: string;
  subjectId: string | null;
  subject: string | null;
  teachingMode: "ONLINE" | "OFFLINE" | "BOTH";
  proposedLearnerId: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

export type CourseSummary = {
  id: string;
  programId: string;
  title: string;
  subject: string | null;
  tutorName: string;
  learnerName: string;
  sessionCount: number;
  price: number | null;
  state: CourseState;
  completed: number;
  upcoming: number;
  createdAt: string;
};

export type MyPrograms = {
  programs: Program[];
  students: Array<{ id: string; fullName: string }>;
  enrollments: CourseSummary[];
};

export type CourseFile = { linkId: string; kind: FileKind; name: string; sizeBytes: number };

export type CourseDetail = {
  id: string;
  role: CourseRole;
  state: CourseState;
  program: {
    title: string;
    description: string;
    objectives: string;
    subject: string | null;
    tutorName: string;
    learnerName: string;
    sessionMinutes: number;
    weekdays: number[];
    startTime: string;
    startDate: string;
  };
  sessionCount: number;
  cancelNoticeHours: number;
  cancelReason: string | null;
  canPay: boolean;
  money: { price: number; paid: number; refunded: number; released: number | null; platformFee: number | null } | null;
  stats: {
    total: number;
    completed: number;
    upcoming: number;
    forfeited: number;
    refunded: number;
    studyMinutes: number;
    topicsTotal: number;
    topicsCovered: number;
    assignments: number;
    submitted: number;
    graded: number;
    averagePercent: number | null;
  };
  assessment: string | null;
  goals: string | null;
  topics: Array<{ id: string; stage: string; title: string; status: TopicStatus; result: { percent: number; count: number } | null }>;
  sessions: Array<{
    bookingId: string;
    startsAt: string;
    endsAt: string;
    status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
    rescheduled: boolean;
    charged: boolean;
    started: boolean;
    published: boolean;
    topicIds: string[];
  }>;
  comments: Array<{ bookingId: string; date: string; text: string }>;
  changes: Array<{ id: string; actor: string | null; summary: string; at: string }>;
  assignments: Array<{
    id: string;
    kind: "HOMEWORK" | "TEST";
    title: string;
    topicId: string | null;
    dueAt: string | null;
    submittedAt: string | null;
    gradedAt: string | null;
    score: number | null;
    maxScore: number | null;
    late: boolean;
  }>;
  files: Array<CourseFile & { fileId: string; bookingId: string | null }>;
  disputes: Array<{ id: string; message: string; status: "OPEN" | "RESOLVED"; resolution: string | null }>;
};

export type Question = {
  id: string;
  type: "CHOICE" | "ESSAY";
  prompt: string;
  options: string[];
  answer: number | null;
  points: number;
  tag: string | null;
};

export type Assignment = {
  id: string;
  role: CourseRole;
  enrollmentId: string;
  active: boolean;
  kind: "HOMEWORK" | "TEST";
  title: string;
  instructions: string;
  dueAt: string | null;
  timeLimitMinutes: number | null;
  endsAt: string | null;
  closed: boolean;
  questionCount: number;
  items: Array<Omit<Question, "tag">>;
  submission: {
    text: string | null;
    answers: Record<string, number | string>;
    startedAt: string;
    submittedAt: string | null;
    gradedAt: string | null;
    late: boolean;
    scores: Record<string, number>;
    score: number | null;
    maxScore: number | null;
    feedback: string | null;
  } | null;
  files: CourseFile[];
};

export type Library = {
  lessons: Array<{ bookingId: string; date: string; subject: string | null; tutorName: string; learnerName: string | null; program: string | null; recordings: number; journal: boolean }>;
  files: Array<CourseFile & { date: string; program: string; subject: string | null; tutorName: string; bookingId: string | null }>;
  results: Array<{ assignmentId: string; title: string; kind: "HOMEWORK" | "TEST"; program: string; learnerName: string; score: number; maxScore: number; date: string }>;
};

export const COURSE_STATE: Record<CourseState, { label: string; tone: "info" | "success" | "neutral" | "warning" }> = {
  REGISTERED: { label: "Chờ thanh toán", tone: "warning" },
  ACTIVE: { label: "Đang học", tone: "info" },
  COMPLETED: { label: "Hoàn thành", tone: "success" },
  CANCELLED: { label: "Đã huỷ", tone: "neutral" },
};
export const TOPIC_STATUS: Record<TopicStatus, string> = { NOT_STARTED: "Chưa học", IN_PROGRESS: "Đang học", COVERED: "Đã dạy xong" };
export const FILE_KINDS: Record<FileKind, string> = { MATERIAL: "Tài liệu", LESSON_PLAN: "Giáo án", ASSIGNMENT: "Đề bài", SUBMISSION: "Bài nộp" };
export const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export const money = (value: number) => `${value.toLocaleString("vi-VN")}đ`;
export const dateTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const day = (value: string) => new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
export const scheduleText = (weekdays: number[], startTime: string) => `${weekdays.map((item) => WEEKDAYS[item]).join(", ")} lúc ${startTime}`;

export const send = <T,>(path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: object) =>
  lessonRequest<T>(path, { method, body: method === "DELETE" ? undefined : JSON.stringify(body ?? {}) });

export function uploadFile(enrollmentId: string, file: File, fields: { kind: FileKind; assignmentId?: string; bookingId?: string }) {
  const form = new FormData();
  // Text fields go first so the server has them when the file arrives.
  for (const [key, value] of Object.entries(fields)) if (value) form.append(key, value);
  form.append("file", file);
  return lessonRequest(`/enrollments/${enrollmentId}/files`, { method: "POST", body: form });
}

/** Downloads authenticate with the session cookie. */
export const fileUrl = (linkId: string) => `${API_URL}/learning-files/${linkId}`;
