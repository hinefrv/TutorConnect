"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Button, Card, ConfirmDialog, FeedbackState, PageHeader, Skeleton, StatusBadge } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import {
  acceptInvite,
  askSupport,
  cancelInvite,
  declineInvite,
  FAMILY_ACTIONS,
  FamilyOverview,
  getFamily,
  INVITE_STATUS,
  InviteDirection,
  revokeLink,
  SCOPE_LABELS,
  sendInvite,
  setBirthDate,
  shareScopes,
  ShareScope,
} from "@/lib/family-api";

const SCOPES = Object.keys(SCOPE_LABELS) as ShareScope[];
const RELATIONSHIPS = ["Cha", "Mẹ", "Người giám hộ", "Người thân"];
const input = "mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 text-sm";
const muted = "text-sm text-[var(--on-surface-variant)]";
const date = (value: string) => new Date(value).toLocaleDateString("vi-VN");
const shared = (scopes: ShareScope[]) => ["Lịch học và nhật ký", ...scopes.map((scope) => SCOPE_LABELS[scope])].join(", ");

function ScopeBoxes({ onChange, value }: { onChange: (value: ShareScope[]) => void; value: ShareScope[] }) {
  return (
    <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
      <legend className="mb-1 text-sm font-medium">Ngoài lịch học và nhật ký, chia sẻ thêm</legend>
      {SCOPES.map((scope) => (
        <label className="flex items-center gap-2 text-sm" key={scope}>
          <input
            checked={value.includes(scope)}
            onChange={(e) => onChange(e.target.checked ? [...value, scope] : value.filter((item) => item !== scope))}
            type="checkbox"
          />
          {SCOPE_LABELS[scope]}
        </label>
      ))}
    </fieldset>
  );
}

export default function FamilyPage() {
  const [data, setData] = useState<FamilyOverview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [direction, setDirection] = useState<InviteDirection>("LEARNER_INVITES");
  const [email, setEmail] = useState("");
  const [relationship, setRelationship] = useState(RELATIONSHIPS[0]);
  const [scopes, setScopes] = useState<ShareScope[]>([]);
  const [answer, setAnswer] = useState<Record<string, ShareScope[]>>({});
  const [birth, setBirth] = useState("");
  const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState<{ id: string; text: string } | null>(null);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Không thực hiện được.");
  const load = useCallback(() => {
    if (!getAccessToken()) return; // the shell redirects to the login page
    getFamily().then(setData).catch(fail);
  }, []);
  useEffect(() => load(), [load]);

  async function act(action: () => Promise<FamilyOverview>, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setData(await action());
      setNotice(done);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    const ok = await act(
      () => sendInvite({ email, direction, relationship, scopes: direction === "LEARNER_INVITES" ? scopes : undefined }),
      "Đã tạo lời mời. Hệ thống không gửi email: người nhận đăng nhập bằng đúng địa chỉ đó và mở trang Gia đình để chấp nhận.",
    );
    if (ok) setEmail("");
  }

  return (
    <RoleDashboardShell active="family" role="student">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Liên kết phụ huynh và người học, chọn những gì được chia sẻ, hoặc gỡ liên kết." title="Gia đình" />
        {error ? <p className="rounded-lg bg-[var(--error-container)] p-3 text-sm font-medium text-[var(--error)]" role="alert">{error}</p> : null}
        {notice ? <p className={muted} role="status">{notice}</p> : null}

        {!data ? (
          error ? <FeedbackState actionLabel="Thử lại" description={error} onAction={load} title="Không tải được" tone="error" /> : <Skeleton className="h-48" />
        ) : (
          <>
            <Card>
              <h2 className="text-lg font-semibold">Ngày sinh của bạn</h2>
              {data.me.birthDate ? (
                <p className={`mt-1 ${muted}`}>
                  {date(data.me.birthDate)} · {data.me.minor ? "Chưa thành niên: liên kết cần quản trị viên xác minh và bạn không tự gỡ người giám hộ." : "Người trưởng thành: bạn tự quyết định ai được xem và xem gì."}
                </p>
              ) : (
                <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act(() => setBirthDate(birth), "Đã lưu ngày sinh."); }}>
                  <label className="text-sm font-medium">
                    Cần khai báo trước khi có người theo dõi bạn. Chỉ khai được một lần.
                    <input className={input} onChange={(e) => setBirth(e.target.value)} required type="date" value={birth} />
                  </label>
                  <Button isLoading={busy} type="submit">Lưu</Button>
                </form>
              )}
            </Card>

            {data.received.length ? (
              <Card>
                <h2 className="text-lg font-semibold">Lời mời gửi đến bạn</h2>
                <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                  {data.received.map((item) => {
                    const asksToFollowMe = item.direction === "GUARDIAN_REQUESTS";
                    return (
                      <li className="flex flex-col gap-2 py-3" key={item.id}>
                        <p className="text-sm">
                          <strong>{item.fromName}</strong> ({item.fromEmail}){" "}
                          {asksToFollowMe ? `xin theo dõi việc học của bạn với vai trò ${item.relationship}.` : `mời bạn theo dõi việc học của họ với vai trò ${item.relationship}.`}
                        </p>
                        {asksToFollowMe ? (
                          <ScopeBoxes onChange={(value) => setAnswer({ ...answer, [item.id]: value })} value={answer[item.id] ?? []} />
                        ) : (
                          <p className={muted}>Được xem: {shared(item.scopes)}</p>
                        )}
                        <div className="flex gap-2">
                          <Button disabled={busy} onClick={() => void act(() => acceptInvite(item.id, asksToFollowMe ? (answer[item.id] ?? []) : undefined), "Đã chấp nhận.")} size="sm">Chấp nhận</Button>
                          <Button disabled={busy} onClick={() => void act(() => declineInvite(item.id), "Đã từ chối.")} size="sm" variant="outline">Từ chối</Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ) : null}

            <Card>
              <h2 className="text-lg font-semibold">Người đang theo dõi việc học</h2>
              {data.followers.length ? (
                <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                  {data.followers.map((link) => (
                    <li className="flex flex-col gap-2 py-3" key={link.id}>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 flex-1 break-words text-sm">
                          <strong>{link.name}</strong> · {link.relationship ?? "Người theo dõi"} · {link.email} · từ {date(link.since)}
                        </p>
                        {link.verified ? <StatusBadge tone="success">Đã xác minh</StatusBadge> : null}
                        {link.removable ? (
                          <Button disabled={busy} onClick={() => setRemoving({ id: link.id, text: `${link.name} sẽ không còn xem được gì ngay lập tức.` })} size="sm" variant="danger">Gỡ</Button>
                        ) : null}
                      </div>
                      <ScopeBoxes onChange={(value) => void act(() => shareScopes(link.id, value), "Đã đổi phạm vi chia sẻ.")} value={link.scopes} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-1 ${muted}`}>Chưa có ai theo dõi.</p>
              )}
              {!data.followerRecordings ? <p className={`mt-2 ${muted}`}>Quản trị viên đang tắt việc chia sẻ bản ghi cho người theo dõi.</p> : null}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Người học bạn đang theo dõi</h2>
              {data.following.length ? (
                <ul className="mt-2 divide-y divide-[var(--outline-variant)]">
                  {data.following.map((link) => (
                    <li className="flex flex-wrap items-center gap-2 py-3" key={link.id}>
                      <p className="min-w-0 flex-1 break-words text-sm">
                        <strong>{link.learnerName}</strong> · {link.relationship ?? "Người theo dõi"} · Được xem: {shared(link.scopes)}
                      </p>
                      <Button disabled={busy} onClick={() => setRemoving({ id: link.id, text: `Bạn sẽ ngừng theo dõi ${link.learnerName}.` })} size="sm" variant="outline">Ngừng theo dõi</Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-1 ${muted}`}>Bạn chưa theo dõi ai. Khi có liên kết, chọn người học ở đầu trang Tổng quan.</p>
              )}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Tạo lời mời</h2>
              <form className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3" onSubmit={invite}>
                <label className="text-sm font-medium">
                  Bạn muốn
                  <select className={input} onChange={(e) => setDirection(e.target.value as InviteDirection)} value={direction}>
                    <option value="LEARNER_INVITES">Mời người theo dõi việc học của tôi</option>
                    <option value="GUARDIAN_REQUESTS">Xin theo dõi việc học của con / người thân</option>
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Email tài khoản của người kia
                  <input className={input} onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
                </label>
                <label className="text-sm font-medium">
                  {direction === "LEARNER_INVITES" ? "Họ là gì của bạn" : "Bạn là gì của họ"}
                  <select className={input} onChange={(e) => setRelationship(e.target.value)} value={relationship}>
                    {RELATIONSHIPS.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                {direction === "LEARNER_INVITES" ? <div className="sm:col-span-3"><ScopeBoxes onChange={setScopes} value={scopes} /></div> : null}
                <div className="sm:col-span-3"><Button isLoading={busy} type="submit">Tạo lời mời</Button></div>
              </form>
              {data.sent.length ? (
                <ul className="mt-4 divide-y divide-[var(--outline-variant)] border-t border-[var(--outline-variant)]">
                  {data.sent.map((item) => (
                    <li className="flex flex-wrap items-center gap-2 py-2 text-sm" key={item.id}>
                      <span className="min-w-0 flex-1 break-words">{item.email} · {date(item.createdAt)}</span>
                      <StatusBadge tone={item.status === "ACCEPTED" ? "success" : item.status === "PENDING" || item.status === "AWAITING_VERIFICATION" ? "warning" : "neutral"}>
                        {INVITE_STATUS[item.status] ?? item.status}
                      </StatusBadge>
                      {item.status === "PENDING" || item.status === "AWAITING_VERIFICATION" ? (
                        <Button disabled={busy} onClick={() => void act(() => cancelInvite(item.id), "Đã huỷ lời mời.")} size="sm" variant="ghost">Huỷ</Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold">Yêu cầu hỗ trợ</h2>
              <p className={`mt-1 ${muted}`}>Dùng khi cần sửa ngày sinh, gỡ liên kết được bảo vệ, hoặc nghi có người xem không đúng.</p>
              <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void act(() => askSupport(message), "Đã gửi yêu cầu.").then((ok) => ok && setMessage("")); }}>
                <textarea aria-label="Nội dung yêu cầu" className="rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 py-2 text-sm" maxLength={2000} minLength={10} onChange={(e) => setMessage(e.target.value)} required rows={3} value={message} />
                <div><Button isLoading={busy} type="submit" variant="outline">Gửi</Button></div>
              </form>
              <ul className="mt-2 space-y-2">
                {data.support.map((item) => (
                  <li className="text-sm" key={item.id}>
                    {date(item.createdAt)} · {item.message}
                    <span className={`block ${muted}`}>{item.status === "OPEN" ? "Đang chờ xử lý" : `Trả lời: ${item.resolution}`}</span>
                  </li>
                ))}
              </ul>
            </Card>

            {data.history.length ? (
              <Card>
                <h2 className="text-lg font-semibold">Lịch sử quyền và chia sẻ</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {data.history.map((item) => (
                    <li key={item.id}>
                      {new Date(item.at).toLocaleString("vi-VN")} · {FAMILY_ACTIONS[item.action] ?? item.action}
                      {item.actor ? ` · bởi ${item.actor}` : ""}
                      {item.subject ? ` · với ${item.subject}` : ""}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </>
        )}

        <ConfirmDialog
          cancelLabel="Giữ lại"
          confirmLabel="Gỡ liên kết"
          description={removing?.text ?? ""}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const target = removing;
            setRemoving(null);
            if (target) void act(() => revokeLink(target.id), "Đã gỡ liên kết.");
          }}
          open={!!removing}
          title="Gỡ liên kết?"
        />
      </div>
    </RoleDashboardShell>
  );
}
