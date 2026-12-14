import { lessonRequest } from "./lesson-api";

export type ShareScope = "recordings" | "payments";
export type InviteDirection = "LEARNER_INVITES" | "GUARDIAN_REQUESTS";

export const SCOPE_LABELS: Record<ShareScope, string> = {
  recordings: "Bản ghi âm và bản chép lời",
  payments: "Học phí",
};

export const INVITE_STATUS: Record<string, string> = {
  PENDING: "Chờ chấp nhận",
  AWAITING_VERIFICATION: "Chờ quản trị viên xác minh",
  ACCEPTED: "Đã liên kết",
  DECLINED: "Bị từ chối",
  CANCELLED: "Đã huỷ",
  REJECTED: "Không được xác minh",
  EXPIRED: "Hết hạn",
};

export const FAMILY_ACTIONS: Record<string, string> = {
  LINKED: "Liên kết có hiệu lực",
  AGREED_AWAITING_VERIFICATION: "Đã đồng ý, chờ xác minh",
  VERIFIED: "Quản trị viên xác minh",
  SHARING_CHANGED: "Đổi phạm vi chia sẻ",
  REVOKED: "Gỡ liên kết",
  LEFT: "Người theo dõi tự rời",
  REVOKED_BY_ADMIN: "Quản trị viên gỡ liên kết",
  RECORDS_OPENED: "Mở bản ghi hoặc bản chép lời",
};

type Invite = {
  id: string;
  direction: InviteDirection;
  relationship: string;
  scopes: ShareScope[];
  status: string;
  expiresAt: string;
  createdAt: string;
};

export type FamilyOverview = {
  me: { birthDate: string | null; minor: boolean | null };
  followerRecordings: boolean;
  followers: Array<{
    id: string;
    learnerName: string;
    name: string;
    email: string;
    relationship: string | null;
    scopes: ShareScope[];
    verified: boolean;
    since: string;
    removable: boolean;
  }>;
  following: Array<{
    id: string;
    learnerId: string;
    learnerName: string;
    relationship: string | null;
    scopes: ShareScope[];
    verified: boolean;
    since: string;
  }>;
  sent: Array<Invite & { email: string }>;
  received: Array<Invite & { fromName: string; fromEmail: string }>;
  history: Array<{ id: string; action: string; detail: string | null; actor: string | null; subject: string | null; at: string }>;
  support: Array<{ id: string; message: string; status: "OPEN" | "RESOLVED"; resolution: string | null; createdAt: string }>;
};

const call = (path: string, method = "GET", body?: object) =>
  lessonRequest<FamilyOverview>(`/family${path}`, method === "GET" ? {} : { method, body: JSON.stringify(body ?? {}) });

export const getFamily = () => call("");
export const setBirthDate = (birthDate: string) => call("/birth-date", "PUT", { birthDate });
export const sendInvite = (input: { email: string; direction: InviteDirection; relationship: string; scopes?: ShareScope[] }) =>
  call("/invites", "POST", input);
export const acceptInvite = (id: string, scopes?: ShareScope[]) => call(`/invites/${id}/accept`, "POST", { scopes });
export const declineInvite = (id: string) => call(`/invites/${id}/decline`, "POST");
export const cancelInvite = (id: string) => call(`/invites/${id}`, "DELETE");
export const shareScopes = (id: string, scopes: ShareScope[]) => call(`/links/${id}`, "PATCH", { scopes });
export const revokeLink = (id: string) => call(`/links/${id}`, "DELETE");
export const askSupport = (message: string) => call("/support", "POST", { message });
