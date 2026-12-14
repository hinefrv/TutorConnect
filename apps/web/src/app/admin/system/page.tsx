"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import {
  AdminActionDialog,
  AdminAlert,
  AdminEmptyState,
  AdminMetric,
  AdminMetricGrid,
  AdminPage,
  AdminPageHeader,
  AdminPager,
  AdminSelectField,
  AdminTableLoading,
} from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { Button, Card, CardDescription, CardHeader, CardTitle, DataTable, DataTableBody, DataTableHead, StatusBadge } from "@/components/ui";
import {
  AdminSystemEvent,
  AdminSystemOverview,
  getAdminSystem,
  getAdminSystemEvents,
  getPlatformFee,
  sendAdminAnnouncement,
  ServiceHealth,
  setPlatformFee,
} from "@/lib/admin-api";
import { getAccessToken } from "@/lib/auth-storage";

type Kind = "ALL" | "ERROR" | "LOGIN_FAILED";
type Audience = "ALL" | "STUDENT" | "TUTOR";

const SERVICES: Record<keyof AdminSystemOverview["services"], string> = {
  database: "Cơ sở dữ liệu",
  speech: "Nhận diện giọng nói",
  redis: "Redis (giới hạn tần suất)",
  ai: "Khóa Claude API",
  email: "Gửi email",
};
const HEALTH: Record<ServiceHealth, { label: string; tone: "success" | "danger" | "neutral" }> = {
  ok: { label: "Sẵn sàng", tone: "success" },
  down: { label: "Không kết nối được", tone: "danger" },
  not_configured: { label: "Chưa cấu hình", tone: "neutral" },
};
const JOBS: Record<string, string> = { QUEUED: "chờ", PROCESSING: "đang chạy", COMPLETED: "xong", FAILED: "lỗi", CANCELLED: "đã huỷ" };
const fieldClass = "w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2.5 text-sm font-semibold outline-none focus:border-[var(--primary)] focus:shadow-[var(--focus-ring)]";

function size(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return `${(bytes / 1024 ** unit).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ${units[unit]}`;
}

function queueText(counts: Record<string, number>) {
  return Object.entries(counts).map(([status, count]) => `${count} ${JOBS[status] ?? status.toLowerCase()}`).join(" · ") || "Trống";
}

export default function AdminSystemPage() {
  const [overview, setOverview] = useState<AdminSystemOverview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [kind, setKind] = useState<Kind>("ALL");
  const events = useAdminList<AdminSystemEvent>(getAdminSystemEvents, { kind });
  const [audience, setAudience] = useState<Audience>("ALL");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fee, setFee] = useState("");

  const load = useCallback(() => {
    const token = getAccessToken();
    if (!token) return;
    Promise.all([getAdminSystem(token), getPlatformFee(token)])
      .then(([data, current]) => {
        setOverview(data);
        setFee(String(current.percent));
      })
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Không thể tải tình trạng hệ thống."));
  }, []);

  useEffect(load, [load]);

  async function run(action: (token: string) => Promise<string>) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await action(token));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể thực hiện thao tác.");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  function saveFee(event: FormEvent) {
    event.preventDefault();
    void run(async (token) => `Đã đặt phí nền tảng ${(await setPlatformFee(token, Number(fee))).percent}% cho giao dịch mới.`);
  }

  function announce(event: FormEvent) {
    event.preventDefault();
    setConfirming(true);
  }

  return (
    <AdminLayout active="system">
      <AdminPage>
        <AdminPageHeader
          actions={
            <Button
              onClick={() => {
                load();
                events.reload();
              }}
              variant="outline"
            >
              Làm mới
            </Button>
          }
          description="Dịch vụ, hàng đợi, dung lượng, nhật ký lỗi và cấu hình. Không hiển thị nội dung riêng tư hay khóa bí mật."
          title="Hệ thống"
        />

        {error || events.error ? <AdminAlert>{error || events.error}</AdminAlert> : null}
        {notice ? <AdminAlert tone="success">{notice}</AdminAlert> : null}

        <AdminMetricGrid>
          <AdminMetric icon="error" label="Lỗi máy chủ (24 giờ)" note="Mã 5xx" tone="danger" value={overview?.last24Hours.errors ?? "-"} />
          <AdminMetric icon="lock" label="Đăng nhập thất bại (24 giờ)" note="Theo dõi dò mật khẩu" tone="warning" value={overview?.last24Hours.failedLogins ?? "-"} />
          <AdminMetric icon="support_agent" label="Yêu cầu chờ xử lý" note={`${overview?.support.familyRequests ?? 0} gia đình · ${overview?.support.programDisputes ?? 0} khiếu nại gói học`} tone="info" value={overview ? overview.support.familyRequests + overview.support.programDisputes : "-"} />
        </AdminMetricGrid>

        {overview ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Dịch vụ và hàng đợi</CardTitle>
              </CardHeader>
              <ul className="grid gap-3">
                {(Object.keys(SERVICES) as (keyof typeof SERVICES)[]).map((key) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold" key={key}>
                    {SERVICES[key]}
                    <StatusBadge tone={HEALTH[overview.services[key]].tone}>{HEALTH[overview.services[key]].label}</StatusBadge>
                  </li>
                ))}
              </ul>
              <dl className="mt-5 grid gap-2 text-sm">
                <div><dt className="font-bold">Nhận diện giọng nói</dt><dd>{queueText(overview.queues.transcription)}</dd></div>
                <div><dt className="font-bold">Tóm tắt AI</dt><dd>{queueText(overview.queues.summaries)}</dd></div>
              </dl>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Dung lượng và học tập</CardTitle>
                <CardDescription>Chỉ số lượng và kích thước.</CardDescription>
              </CardHeader>
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                {[
                  ["Bản ghi âm", size(overview.storage.recordingBytes)],
                  ["Tài liệu học", size(overview.storage.learningFileBytes)],
                  ["Giấy tờ định danh", size(overview.storage.identityDocumentBytes)],
                  ["Ổ đĩa còn trống", size(overview.storage.freeDiskBytes)],
                  ["Bài tập đã giao", overview.learning.assignments],
                  ["Bài đã nộp", overview.learning.submissions],
                  ["Báo cáo học tập", overview.learning.reports],
                  ["Bộ ôn tập AI", overview.learning.studySets],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[var(--on-surface-variant)]">{label}</dt>
                    <dd className="font-black tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Thông báo toàn hệ thống</CardTitle>
              <CardDescription>Gửi vào trang Thông báo của tài khoản đang hoạt động.</CardDescription>
            </CardHeader>
            <form className="grid gap-3" onSubmit={announce}>
              <AdminSelectField<Audience>
                label="Người nhận"
                onChange={setAudience}
                options={[
                  { label: "Học viên và gia sư", value: "ALL" },
                  { label: "Học viên, phụ huynh", value: "STUDENT" },
                  { label: "Gia sư", value: "TUTOR" },
                ]}
                value={audience}
              />
              <label className="grid gap-1.5 text-xs font-bold">
                Tiêu đề
                <input className={fieldClass} maxLength={120} onChange={(event) => setTitle(event.target.value)} required value={title} />
              </label>
              <label className="grid gap-1.5 text-xs font-bold">
                Nội dung
                <textarea className={fieldClass} maxLength={1000} onChange={(event) => setBody(event.target.value)} required rows={4} value={body} />
              </label>
              <Button disabled={busy || !title.trim() || !body.trim()} type="submit">
                Gửi thông báo
              </Button>
            </form>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Phí nền tảng</CardTitle>
              <CardDescription>Áp dụng cho giao dịch tạo sau khi lưu; giao dịch cũ giữ nguyên.</CardDescription>
            </CardHeader>
            <form className="grid gap-3" onSubmit={saveFee}>
              <label className="grid gap-1.5 text-xs font-bold">
                Tỷ lệ (%)
                <input className={fieldClass} inputMode="decimal" max={50} min={0} onChange={(event) => setFee(event.target.value)} required step="0.01" type="number" value={fee} />
              </label>
              <Button disabled={busy || fee === ""} type="submit" variant="outline">
                Lưu tỷ lệ
              </Button>
            </form>
          </Card>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-black">Nhật ký lỗi và bảo mật</h2>
          <AdminSelectField<Kind>
            label="Loại"
            onChange={setKind}
            options={[
              { label: "Tất cả", value: "ALL" },
              { label: "Lỗi máy chủ", value: "ERROR" },
              { label: "Đăng nhập thất bại", value: "LOGIN_FAILED" },
            ]}
            value={kind}
          />
        </div>
        <DataTable tableClassName="min-w-[760px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Thời gian</th>
              <th className="px-5 py-4" scope="col">Loại</th>
              <th className="px-5 py-4" scope="col">Chi tiết</th>
              <th className="px-5 py-4" scope="col">Tài khoản</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {events.loading ? (
              <AdminTableLoading colSpan={4} rows={3} />
            ) : events.items.length ? (
              events.items.map((event) => (
                <tr key={event.id}>
                  <td className="px-5 py-4 text-sm tabular-nums">{new Date(event.createdAt).toLocaleString("vi-VN")}</td>
                  <td className="px-5 py-4 text-sm font-semibold">{event.kind === "ERROR" ? `Lỗi ${event.status ?? ""}` : "Đăng nhập thất bại"}</td>
                  <td className="break-all px-5 py-4 text-sm">{[event.method, event.path, event.message].filter(Boolean).join(" ")}</td>
                  <td className="px-5 py-4 text-sm">{event.account ?? "-"}</td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={4} description="Chưa ghi nhận sự kiện nào." title="Không có sự kiện" />
            )}
          </DataTableBody>
        </DataTable>
        <AdminPager loading={events.loading} onPage={events.setPage} page={events.page} pageCount={events.pageCount} total={events.total} />

        <AdminActionDialog
          busy={busy}
          confirmLabel="Gửi"
          description={`Gửi "${title}" tới ${audience === "ALL" ? "mọi học viên và gia sư" : audience === "STUDENT" ? "mọi học viên, phụ huynh" : "mọi gia sư"}. Thông báo đã gửi không thu hồi được.`}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            void run(async (token) => {
              const { recipients } = await sendAdminAnnouncement(token, { audience, title, body });
              setTitle("");
              setBody("");
              return `Đã gửi tới ${recipients} tài khoản.`;
            })
          }
          open={confirming}
          title="Xác nhận gửi thông báo"
          tone="primary"
        />
      </AdminPage>
    </AdminLayout>
  );
}
