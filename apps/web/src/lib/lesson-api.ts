import { applyAuthHeaders, getAccessToken } from "./auth-storage";
import { API_URL } from "@/lib/config";

export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";

export type LessonRecording = {
  id: string;
  source: "LIVE" | "UPLOAD";
  status: "UPLOADING" | "UPLOADED";
  fileName: string | null;
  createdByName: string;
  mine: boolean;
  createdAt: string;
  sizeBytes: number;
  durationSeconds: number | null;
  markers: number[];
  audioAvailable: boolean;
  job: { status: JobStatus; progressSeconds: number; errorCode: string | null } | null;
};

export type Lesson = {
  bookingId: string;
  viewer: "TUTOR" | "LEARNER" | "FOLLOWER";
  booking: {
    status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
    startsAt: string;
    endsAt: string;
    teachingMode: "ONLINE" | "OFFLINE" | "BOTH";
    subject: string | null;
    tutorName: string;
    learnerName: string;
    paymentStatus: "PENDING" | "PAID" | "FAILED" | "CANCELLED" | "REFUNDED" | null;
  };
  session: {
    state: "NOT_STARTED" | "IN_PROGRESS" | "ENDED";
    startedAt: string | null;
    endedAt: string | null;
    learnerJoinedAt: string | null;
    canStart: boolean;
    startBlockedReason: string | null;
    canEnd: boolean;
    canJoin: boolean;
  };
  consent: { termsVersion: string; tutor: boolean; learner: boolean; mine: boolean };
  recording: {
    canRecordLive: boolean;
    canUpload: boolean;
    blockedReason: string | null;
    maxMinutes: number;
    maxUploadMb: number;
    retentionDays: number;
    liveNow: boolean;
  };
  recordings: LessonRecording[];
};

export type Transcript = {
  recordingId: string;
  markers: number[];
  status: JobStatus | null;
  model: string | null;
  segments: Array<{ startMs: number; endMs: number; text: string; lowConfidence: boolean }>;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Access tokens last 15 minutes; a lesson lasts longer than that. */
function refreshSession() {
  refreshing ??= fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function lessonRequest<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const method = init.method ?? "GET";
  const headers = new Headers(init.headers);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  await applyAuthHeaders(headers, getAccessToken(), method);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: "include" });
  } catch {
    throw new ApiError("Mất kết nối tới máy chủ.", 0);
  }
  if (response.status === 401 && !retried && (await refreshSession())) {
    return lessonRequest<T>(path, init, true);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      typeof body?.message === "string" ? body.message : "Không thực hiện được. Bạn thử lại nhé.",
      response.status,
    );
  }
  return body as T;
}

const json = (method: string, body?: object): RequestInit => ({ method, body: JSON.stringify(body ?? {}) });

export const getLesson = (bookingId: string) => lessonRequest<Lesson>(`/lessons/${bookingId}`);
export const lessonAction = (bookingId: string, action: "start" | "end" | "join") =>
  lessonRequest<Lesson>(`/lessons/${bookingId}/${action}`, json("POST"));
export const grantConsent = (bookingId: string, termsVersion: string) =>
  lessonRequest<Lesson>(`/lessons/${bookingId}/consent`, json("PUT", { termsVersion }));
export const revokeConsent = (bookingId: string) =>
  lessonRequest<Lesson>(`/lessons/${bookingId}/consent`, { method: "DELETE" });

export const createRecording = (bookingId: string, input: { source: "LIVE" | "UPLOAD"; mimeType: string; fileName?: string }) =>
  lessonRequest<{ id: string; maxPartBytes: number }>(`/lessons/${bookingId}/recordings`, json("POST", input));
export const putPart = (recordingId: string, index: number, data: Blob) =>
  lessonRequest<{ index: number }>(`/recordings/${recordingId}/parts/${index}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: data,
  });
export const getParts = (recordingId: string) =>
  lessonRequest<{ status: string; parts: Array<{ index: number }> }>(`/recordings/${recordingId}/parts`);
export const completeRecording = (recordingId: string, partCount: number, markers: number[]) =>
  lessonRequest<{ id: string }>(`/recordings/${recordingId}/complete`, json("POST", { partCount, markers }));

export const getTranscript = (recordingId: string) => lessonRequest<Transcript>(`/recordings/${recordingId}/transcript`);
export const retryTranscript = (recordingId: string) => lessonRequest(`/recordings/${recordingId}/retry`, json("POST"));
export const deleteRecording = (recordingId: string) => lessonRequest(`/recordings/${recordingId}`, { method: "DELETE" });
export const recordingAudioUrl = (recordingId: string) => `${API_URL}/recordings/${recordingId}/audio`;

export function formatClock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 * 1024
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 * 1024
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : `${Math.ceil(bytes / 1024)} KB`;

export const JOB_ERRORS: Record<string, string> = {
  no_speech: "Không nghe thấy tiếng nói trong bản ghi.",
  too_long: "Bản ghi dài hơn giới hạn cho phép.",
  too_large: "Tệp lớn hơn giới hạn cho phép.",
  unreadable: "Không đọc được tệp âm thanh.",
  unavailable: "Dịch vụ nhận diện đang tạm ngưng, hệ thống sẽ tự thử lại.",
  busy: "Dịch vụ nhận diện đang bận, hệ thống sẽ tự thử lại.",
  interrupted: "Quá trình nhận diện bị gián đoạn.",
  consent_revoked: "Đã dừng vì một bên rút đồng ý ghi âm.",
  cancelled_by_admin: "Quản trị viên đã huỷ tác vụ.",
};
