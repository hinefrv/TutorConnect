"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import { AdminAlert, AdminPage, AdminPageHeader } from "@/components/admin/admin-ui";
import { Button, Card, Skeleton, StatusBadge } from "@/components/ui";
import { FAMILY_ACTIONS, INVITE_STATUS, SCOPE_LABELS, ShareScope } from "@/lib/family-api";
import { lessonRequest } from "@/lib/lesson-api";

type Person = { id: string; fullName: string; email: string };
type Policy = { invitationDays: number; maxFollowers: number; verifyMinorLinks: boolean; followerRecordings: boolean };
type Overview = {
  policy: Policy;
  links: Array<{ id: string; guardian: Person & { status: string }; learnerName: string; learnerEmail: string | null; minor: boolean | null; relationship: string | null; scopes: ShareScope[]; verified: boolean; createdAt: string; revokedAt: string | null }>;
  invites: Array<{ id: string; status: string; relationship: string; inviter: string; invitee: string; guardianName: string | null; learnerName: string | null; birthDate: string | null; note: string | null; createdAt: string }>;
  support: Array<{ id: string; from: string; fromName: string; learnerId: string | null; birthDate: string | null; message: string; status: "OPEN" | "RESOLVED"; resolution: string | null; createdAt: string }>;
  events: Array<{ id: string; learnerName: string; actor: string | null; subject: string | null; action: string; detail: string | null; at: string }>;
};

const muted = "text-sm text-[var(--on-surface-variant)]";
const input = "mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 text-sm";
const date = (value: string) => new Date(value).toLocaleDateString("vi-VN");

/** A decision is only possible together with what it is based on. */
function Decision({ actions, busy }: { actions: Array<{ label: string; danger?: boolean; run: (reason: string) => void }>; busy: boolean }) {
  const [reason, setReason] = useState("");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input aria-label="Căn cứ hoặc lý do" className={`${input} mt-0 min-w-0 flex-1 basis-64`} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Căn cứ hoặc lý do (ít nhất 10 ký tự)" value={reason} />
      {actions.map((action) => (
        <Button disabled={busy || reason.trim().length < 10} key={action.label} onClick={() => action.run(reason.trim())} size="sm" variant={action.danger ? "danger" : "outline"}>
          {action.label}
        </Button>
      ))}
    </div>
  );
}

export default function AdminFamilyPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [birth, setBirth] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Không thực hiện được.");

  // Each read is written to the audit log, so there is no background polling.
  const load = useCallback(() => {
    lessonRequest<Overview>("/admin/family")
      .then((value) => {
        setData(value);
        setPolicy((current) => current ?? value.policy);
      })
      .catch(fail);
  }, []);
  useEffect(() => load(), [load]);

  async function act(path: string, body: object, done: string, method = "POST") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await lessonRequest(`/admin/family${path}`, { method, body: JSON.stringify(body) });
      setNotice(done);
      load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const waiting = data?.invites.filter((item) => item.status === "AWAITING_VERIFICATION") ?? [];
  const guardians = new Map<string, Person & { status: string; learners: number }>();
  for (const link of data?.links ?? []) {
    const entry = guardians.get(link.guardian.id) ?? { ...link.guardian, learners: 0 };
    if (!link.revokedAt) entry.learners += 1;
    guardians.set(link.guardian.id, entry);
  }

  return (
    <AdminLayout active="family">
      <AdminPage>
        <AdminPageHeader
          actions={<Button onClick={load} variant="outline">Tải lại</Button>}
          description="Xác minh và gỡ liên kết do người dùng yêu cầu. Quản trị viên không tạo được liên kết và không mở được bản ghi của học viên."
          title="Phụ huynh & quyền truy cập"
        />
        {error ? <AdminAlert>{error}</AdminAlert> : null}
        {notice ? <AdminAlert tone="success">{notice}</AdminAlert> : null}
        {!data ? <Skeleton className="h-48" /> : (
          <>
            <Card>
              <h2 className="text-lg font-semibold">Chờ xác minh ({waiting.length})</h2>
              <p className={muted}>Cả hai bên đã đồng ý. Chỉ xác minh khi đã đối chiếu giấy tờ hoặc căn cứ khác, và ghi lại căn cứ đó.</p>
              <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                {waiting.map((item) => (
                  <li className="break-words py-3 text-sm [overflow-wrap:anywhere]" key={item.id}>
                    <strong>{item.guardianName}</strong> là {item.relationship} của <strong>{item.learnerName}</strong> (sinh {item.birthDate ? date(item.birthDate) : "chưa rõ"}). Lời mời {item.inviter} → {item.invitee}.
                    <Decision
                      actions={[
                        { label: "Xác minh", run: (reason) => void act(`/invites/${item.id}/verify`, { reason }, "Đã xác minh liên kết.") },
                        { label: "Từ chối", danger: true, run: (reason) => void act(`/invites/${item.id}/reject`, { reason }, "Đã từ chối.") },
                      ]}
                      busy={busy}
                    />
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Yêu cầu hỗ trợ</h2>
              <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                {data.support.map((item) => (
                  <li className="break-words py-3 text-sm [overflow-wrap:anywhere]" key={item.id}>
                    <StatusBadge tone={item.status === "OPEN" ? "warning" : "neutral"}>{item.status === "OPEN" ? "Chờ xử lý" : "Đã xử lý"}</StatusBadge>{" "}
                    {item.fromName} ({item.from}) · {date(item.createdAt)}
                    <p className="mt-1 break-words">{item.message}</p>
                    {item.resolution ? <p className={muted}>Trả lời: {item.resolution}</p> : null}
                    {item.status === "OPEN" ? (
                      <>
                        {item.learnerId ? (
                          <label className="mt-2 block text-sm">
                            Sửa ngày sinh (đang là {item.birthDate ? date(item.birthDate) : "chưa khai"})
                            <input className={`${input} max-w-xs`} onChange={(e) => setBirth({ ...birth, [item.id]: e.target.value })} type="date" value={birth[item.id] ?? ""} />
                          </label>
                        ) : null}
                        <Decision
                          actions={[
                            { label: "Trả lời và đóng", run: (reason) => void act(`/support/${item.id}/resolve`, { reason }, "Đã trả lời yêu cầu.") },
                            ...(item.learnerId && birth[item.id]
                              ? [{ label: "Sửa ngày sinh", run: (reason: string) => void act(`/learners/${item.learnerId}/birth-date`, { reason, birthDate: birth[item.id] }, "Đã sửa ngày sinh.", "PATCH") }]
                              : []),
                          ]}
                          busy={busy}
                        />
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
              {data.support.length ? null : <p className={muted}>Không có yêu cầu nào.</p>}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Tài khoản phụ huynh ({guardians.size})</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {[...guardians.values()].map((item) => (
                  <li key={item.id}>{item.fullName} · {item.email} · {item.status === "ACTIVE" ? "đang hoạt động" : item.status} · theo dõi {item.learners} người học</li>
                ))}
              </ul>
              <p className={`mt-2 ${muted}`}>Khoá hoặc mở khoá tài khoản ở trang “Người dùng”.</p>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Liên kết phụ huynh – người học</h2>
              <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                {data.links.map((link) => (
                  <li className="break-words py-3 text-sm [overflow-wrap:anywhere]" key={link.id}>
                    <strong>{link.guardian.fullName}</strong> → <strong>{link.learnerName}</strong>
                    {link.learnerEmail ? ` (${link.learnerEmail})` : " (không có tài khoản)"} · {link.relationship ?? "Người theo dõi"} ·{" "}
                    {link.minor === null ? "chưa rõ tuổi" : link.minor ? "chưa thành niên" : "trưởng thành"} · xem thêm: {link.scopes.map((scope) => SCOPE_LABELS[scope]).join(", ") || "không"} ·{" "}
                    {link.revokedAt ? `đã gỡ ${date(link.revokedAt)}` : link.verified ? "đã xác minh" : "do người học cấp"}
                    {link.revokedAt ? null : (
                      <Decision actions={[{ label: "Gỡ liên kết", danger: true, run: (reason) => void act(`/links/${link.id}/revoke`, { reason }, "Đã gỡ liên kết.") }]} busy={busy} />
                    )}
                  </li>
                ))}
              </ul>
              {data.links.length ? null : <p className={muted}>Chưa có liên kết nào.</p>}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Trạng thái lời mời</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {data.invites.map((item) => (
                  <li className="break-words" key={item.id}>
                    {date(item.createdAt)} · {item.inviter} → {item.invitee} · {INVITE_STATUS[item.status] ?? item.status}
                    {item.note ? ` · ${item.note}` : ""}
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Nhật ký cấp quyền và chia sẻ dữ liệu</h2>
              <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto text-sm">
                {data.events.map((item) => (
                  <li className="break-words" key={item.id}>
                    {new Date(item.at).toLocaleString("vi-VN")} · {item.learnerName} · {FAMILY_ACTIONS[item.action] ?? item.action}
                    {item.actor ? ` · bởi ${item.actor}` : ""}
                    {item.subject ? ` · với ${item.subject}` : ""}
                    {item.detail ? ` · ${item.detail}` : ""}
                  </li>
                ))}
              </ul>
            </Card>

            {policy ? (
              <Card>
                <h2 className="text-lg font-semibold">Chính sách bảo vệ dữ liệu học viên</h2>
                <form className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void act("/policy", policy, "Đã lưu chính sách.", "PATCH"); }}>
                  <label className="text-sm font-medium">
                    Lời mời hết hạn sau (ngày)
                    <input className={input} max={30} min={1} onChange={(e) => setPolicy({ ...policy, invitationDays: Number(e.target.value) })} required type="number" value={policy.invitationDays} />
                  </label>
                  <label className="text-sm font-medium">
                    Số người theo dõi tối đa cho một người học
                    <input className={input} max={10} min={1} onChange={(e) => setPolicy({ ...policy, maxFollowers: Number(e.target.value) })} required type="number" value={policy.maxFollowers} />
                  </label>
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input checked={policy.verifyMinorLinks} onChange={(e) => setPolicy({ ...policy, verifyMinorLinks: e.target.checked })} type="checkbox" /> Liên kết với người chưa thành niên cần xác minh
                  </label>
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input checked={policy.followerRecordings} onChange={(e) => setPolicy({ ...policy, followerRecordings: e.target.checked })} type="checkbox" /> Cho phép người theo dõi mở bản ghi được chia sẻ
                  </label>
                  <div><Button isLoading={busy} type="submit">Lưu chính sách</Button></div>
                </form>
              </Card>
            ) : null}
          </>
        )}
      </AdminPage>
    </AdminLayout>
  );
}
