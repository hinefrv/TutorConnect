import { apiFetch, applyAuthHeaders } from "./auth-storage";
import type { EnrollmentStatus, LifecycleStage } from "./learning-api";
import { API_URL } from "@/lib/config";

export type AdminBookingStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
export type AdminPaymentStatus = "PENDING" | "PAID" | "FAILED" | "CANCELLED" | "REFUNDED";
export type AdminPaymentProvider = "MOCK" | "VNPAY" | "MOMO";
export type AdminPayoutStatus = "HELD" | "RELEASED" | "CANCELLED" | "REFUNDED";
export type AdminWithdrawalStatus = "PENDING" | "PROCESSING" | "PAID" | "REJECTED" | "CANCELLED";

export type AdminBooking = {
  id: string;
  subject: string | null;
  cancelledBy: AdminUser["role"] | null;
  overdue: boolean;
  status: AdminBookingStatus;
  startsAt: string;
  endsAt: string;
  studentNote: string | null;
  cancellationReason: string | null;
  teachingMode: "ONLINE" | "OFFLINE" | "BOTH";
  createdAt: string;
  student: {
    id: string;
    fullName: string;
    email: string;
  };
  tutor: {
    id: string;
    fullName: string;
    email: string;
    headline: string | null;
    subjects: Array<{
      id: string;
      level: string;
      subject: {
        id: string;
        name: string;
        slug: string;
        category: string | null;
      };
    }>;
  };
  payment: {
    id: string;
    amount: string;
    currency: string;
    provider: AdminPaymentProvider;
    status: AdminPaymentStatus;
    payoutStatus: AdminPayoutStatus;
    paidAt: string | null;
    refundedAt: string | null;
    revenueReleasedAt: string | null;
    createdAt: string;
  } | null;
};

export type AdminPayment = {
  id: string;
  bookingId: string;
  amount: string;
  platformFeeAmount: string;
  tutorPayoutAmount: string;
  currency: string;
  provider: AdminPaymentProvider;
  status: AdminPaymentStatus;
  payoutStatus: AdminPayoutStatus;
  providerTxnRef: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  revenueReleasedAt: string | null;
  createdAt: string;
  payer: {
    id: string;
    fullName: string;
    email: string;
  };
  student: {
    id: string;
    fullName: string;
    email: string;
  };
  tutor: {
    id: string;
    fullName: string;
    email: string;
    headline: string | null;
  };
  booking: {
    id: string;
    status: AdminBookingStatus;
    startsAt: string;
    endsAt: string;
  };
};

export type AdminWithdrawal = {
  id: string;
  walletId: string;
  tutorProfileId: string;
  amount: string;
  currency: string;
  status: AdminWithdrawalStatus;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  requestedAt: string;
  processedAt: string | null;
  rejectionReason: string | null;
  tutor: {
    id: string;
    fullName: string;
    email: string;
  };
};

export type AdminAuditLog = {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  reason: string | null;
  metadata: unknown;
  createdAt: string;
  actor: { id: string; fullName: string; email: string };
};

export type AdminUser = {
  lifecycleStage: LifecycleStage | null;
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: "STUDENT" | "TUTOR" | "ADMIN" | "SUPER_ADMIN";
  status: "PENDING_EMAIL_VERIFICATION" | "ACTIVE" | "SUSPENDED";
  emailVerifiedAt: string | null;
  createdAt: string;
  bookingCount: number;
  paymentCount: number;
  wallet: { available: string; withdrawn: string; currency: string } | null;
};

export type AdminEnrollment = {
  id: string;
  status: EnrollmentStatus;
  since: string;
  learner: { id: string; fullName: string; email: string };
  tutor: { id: string; fullName: string; email: string };
  totalSessions: number;
  completedSessions: number;
  overdueBookingIds: string[];
  latestBookingId: string | null;
};

export type AdminSummary = {
  lifecycle: Record<LifecycleStage, number>;
  users: {
    total: number;
    students: number;
    tutors: number;
    admins: number;
    active: number;
    suspended: number;
  };
  tutors: {
    totalProfiles: number;
    approved: number;
    pendingReview: number;
    rejected: number;
    draft: number;
  };
  bookings: {
    total: number;
    pending: number;
    confirmed: number;
    completed: number;
    cancelled: number;
  };
  payments: {
    grossPaid: string;
    platformFees: string;
    tutorPayouts: string;
    heldPayouts: string;
    releasedPayouts: string;
    pendingAmount: string;
    refundedAmount: string;
    paidCount: number;
    pendingCount: number;
    refundedCount: number;
  };
};

async function request<T>(path: string, token: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  await applyAuthHeaders(headers, token, options.method || "GET");

  const response = await apiFetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const message = typeof body?.message === "string" ? body.message : "Request failed.";
    throw new Error(message);
  }

  return body as T;
}

export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number };
export type ListParams = Record<string, string | number | undefined>;

function withQuery(path: string, params: ListParams = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== "ALL") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

export function getAdminBookings(token: string, params?: ListParams) {
  return request<Paged<AdminBooking>>(withQuery("/admin/bookings", params), token);
}

export function getAdminBooking(token: string, id: string) {
  return request<AdminBooking>(`/admin/bookings/${encodeURIComponent(id)}`, token);
}

export function getAdminPayments(token: string, params?: ListParams) {
  return request<Paged<AdminPayment>>(withQuery("/admin/payments", params), token);
}

export function getAdminUsers(token: string, params?: ListParams) {
  return request<Paged<AdminUser>>(withQuery("/admin/users", params), token);
}

export function getAdminSummary(token: string) {
  return request<AdminSummary>("/admin/summary", token);
}

export function refundAdminPayment(token: string, id: string, reason?: string) {
  return request<AdminPayment>(`/admin/payments/${id}/refund`, token, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export function getAdminWithdrawals(token: string, params?: ListParams) {
  return request<Paged<AdminWithdrawal>>(withQuery("/admin/withdrawals", params), token);
}

export function markAdminWithdrawalProcessing(token: string, id: string) {
  return request<AdminWithdrawal>(`/admin/withdrawals/${id}/processing`, token, {
    method: "PATCH",
  });
}

export function markAdminWithdrawalPaid(token: string, id: string) {
  return request<AdminWithdrawal>(`/admin/withdrawals/${id}/paid`, token, {
    method: "PATCH",
  });
}

export function rejectAdminWithdrawal(token: string, id: string, reason: string) {
  return request<AdminWithdrawal>(`/admin/withdrawals/${id}/reject`, token, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export function getAdminAuditLogs(token: string, params?: ListParams) {
  return request<Paged<AdminAuditLog>>(withQuery("/admin/audit-logs", params), token);
}

export function getAdminEnrollments(token: string) {
  return request<AdminEnrollment[]>("/admin/enrollments", token);
}

export function cancelAdminBooking(token: string, id: string, reason: string) {
  return request<{ id: string }>(`/admin/bookings/${id}/cancel`, token, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export function suspendAdminUser(token: string, id: string, reason: string) {
  return request<Pick<AdminUser, "id" | "status">>(`/admin/users/${id}/suspend`, token, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export function unsuspendAdminUser(token: string, id: string) {
  return request<Pick<AdminUser, "id" | "status">>(`/admin/users/${id}/unsuspend`, token, {
    method: "PATCH",
  });
}

export type AdminReview = {
  id: string;
  rating: number;
  comment: string | null;
  studentName: string;
  tutorName: string;
  hidden: boolean;
  createdAt: string;
};

export function getAdminReviews(token: string, params?: ListParams) {
  return request<Paged<AdminReview>>(withQuery("/admin/reviews", params), token);
}

export function hideAdminReview(token: string, id: string, reason: string) {
  return request<{ hidden: boolean }>(`/admin/reviews/${id}/hide`, token, { method: "PATCH", body: JSON.stringify({ reason }) });
}

export function restoreAdminReview(token: string, id: string) {
  return request<{ hidden: boolean }>(`/admin/reviews/${id}/restore`, token, { method: "PATCH" });
}

export type ServiceHealth = "ok" | "down" | "not_configured";

export type AdminSystemOverview = {
  services: Record<"database" | "speech" | "redis" | "ai" | "email", ServiceHealth>;
  queues: { transcription: Record<string, number>; summaries: Record<string, number> };
  storage: { recordingBytes: number; learningFileBytes: number; identityDocumentBytes: number; freeDiskBytes: number };
  learning: { assignments: number; submissions: number; reports: number; studySets: number };
  support: { familyRequests: number; programDisputes: number };
  last24Hours: { errors: number; failedLogins: number };
};

export type AdminSystemEvent = {
  id: string;
  kind: "ERROR" | "LOGIN_FAILED";
  method: string | null;
  path: string | null;
  status: number | null;
  account: string | null;
  message: string;
  createdAt: string;
};

export function getAdminSystem(token: string) {
  return request<AdminSystemOverview>("/admin/system", token);
}

export function getAdminSystemEvents(token: string, params?: ListParams) {
  return request<Paged<AdminSystemEvent>>(withQuery("/admin/system/events", params), token);
}

export function sendAdminAnnouncement(token: string, payload: { audience: string; title: string; body: string }) {
  return request<{ recipients: number }>("/admin/system/announcements", token, { method: "POST", body: JSON.stringify(payload) });
}

export function getPlatformFee(token: string) {
  return request<{ percent: number }>("/admin/system/platform-fee", token);
}

export function setPlatformFee(token: string, percent: number) {
  return request<{ percent: number }>("/admin/system/platform-fee", token, { method: "PUT", body: JSON.stringify({ percent }) });
}
