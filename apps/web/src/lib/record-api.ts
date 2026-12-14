import { JobStatus, lessonRequest } from "./lesson-api";

export const SECTIONS = [
  ["overview", "Tóm tắt buổi học"],
  ["topics", "Chủ đề đã giảng"],
  ["keyKnowledge", "Kiến thức trọng tâm"],
  ["definitions", "Định nghĩa, công thức, ví dụ"],
  ["review", "Đoạn cần ôn tập"],
  ["exercises", "Bài tập được nhắc đến"],
  ["unclear", "Cần làm rõ"],
] as const;
export type Section = (typeof SECTIONS)[number][0];

export const NOTES = [
  ["tutorComment", "Nhận xét của gia sư"],
  ["homework", "Bài tập về nhà"],
  ["nextPlan", "Kế hoạch buổi tiếp theo"],
] as const;

export type ReportItem = {
  id: string;
  text: string;
  source: "ai" | "tutor";
  recordingId: string | null;
  segmentId: string | null;
  at: number | null;
  quote: string | null;
};

export type ReportContent = Record<Section, ReportItem[]> & {
  tutorComment: string;
  homework: string;
  nextPlan: string;
};

export type Segment = {
  id: string;
  startMs: number;
  text: string;
  original: string | null;
  edits: number;
  highlighted: boolean;
};

export type RecordView = {
  bookingId: string;
  viewer: "TUTOR" | "LEARNER" | "FOLLOWER";
  /** False for a follower the learner has not shared recordings with. */
  canReadRecords: boolean;
  lesson: {
    subject: string | null;
    tutorName: string;
    learnerName: string;
    startsAt: string;
    startedAt: string | null;
    durationMinutes: number | null;
  };
  recordings: Array<{
    id: string;
    createdAt: string;
    durationSeconds: number | null;
    audioAvailable: boolean;
    markers: number[];
    status: JobStatus | null;
    segments: Segment[];
  }>;
  note: string | null;
  report: {
    draft: ReportContent | null;
    published: ReportContent | null;
    publishedAt: string | null;
    unpublishedChanges: boolean;
    aiGenerated: boolean;
    generatedAt: string | null;
  };
  ai: {
    enabled: boolean;
    tutorAgreed: boolean;
    learnerAgreed: boolean;
    mine: boolean;
    canAgree: boolean;
    needsRecordingConsent: boolean;
    job: { status: JobStatus; errorCode: string | null } | null;
  } | null;
};

export type JournalEntry = {
  bookingId: string;
  role: "TUTOR" | "LEARNER";
  startedAt: string;
  durationMinutes: number | null;
  subject: string | null;
  tutorName: string;
  learnerName: string;
  recordings: number;
  status: "PUBLISHED" | "DRAFT" | "NONE";
  topics: string[];
};

export const SUMMARY_ERRORS: Record<string, string> = {
  disabled: "Quản trị viên đang tắt tính năng tóm tắt.",
  consent: "Đã dừng vì chưa đủ đồng ý dùng AI.",
  not_configured: "Máy chủ chưa được cấu hình khoá AI.",
  no_transcript: "Chưa có bản chép lời để tóm tắt.",
  budget: "Đã hết ngân sách AI của tháng.",
  quota: "Đã đạt số buổi được tóm tắt trong 24 giờ.",
  refused: "Dịch vụ AI từ chối xử lý nội dung này.",
  rejected: "Dịch vụ AI không nhận yêu cầu.",
  busy: "Dịch vụ AI đang bận.",
  unavailable: "Không gọi được dịch vụ AI.",
  truncated: "Kết quả bị cắt giữa chừng.",
  bad_output: "Dịch vụ AI trả kết quả không đọc được.",
  ungrounded: "Kết quả không có căn cứ trong bản chép lời nên đã bị loại.",
  cancelled: "Đã huỷ.",
  cancelled_by_admin: "Quản trị viên đã huỷ tác vụ.",
  failed: "Không tóm tắt được.",
};

const send = (method: string, body: object = {}): RequestInit => ({ method, body: JSON.stringify(body) });
const base = (bookingId: string) => `/lesson-records/${bookingId}`;

export const getRecord = (bookingId: string) => lessonRequest<RecordView>(base(bookingId));
export const getJournal = (learnerId?: string) =>
  lessonRequest<JournalEntry[]>(`/journal${learnerId ? `?learnerId=${encodeURIComponent(learnerId)}` : ""}`);
export const setAiConsent = (bookingId: string, agree: boolean) =>
  lessonRequest<RecordView>(`${base(bookingId)}/ai-consent`, { method: agree ? "PUT" : "DELETE" });
export const requestSummary = (bookingId: string) => lessonRequest<RecordView>(`${base(bookingId)}/summary`, send("POST"));
export const saveReport = (bookingId: string, content: object) => lessonRequest<RecordView>(`${base(bookingId)}/report`, send("PUT", content));
export const publishReport = (bookingId: string) => lessonRequest<RecordView>(`${base(bookingId)}/report/publish`, send("POST"));
export const saveNote = (bookingId: string, content: string) => lessonRequest(`${base(bookingId)}/note`, send("PUT", { content }));
export const editSegment = (id: string, text: string) => lessonRequest(`/transcript-segments/${id}`, send("PUT", { text }));
export const getEdits = (id: string) =>
  lessonRequest<{ original: string; edits: Array<{ before: string; after: string; at: string }> }>(`/transcript-segments/${id}/edits`);
export const highlightSegment = (id: string, highlighted: boolean) =>
  lessonRequest(`/transcript-segments/${id}/highlight`, send("PUT", { highlighted }));
