"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import {
  AdminAlert,
  AdminEmptyState,
  AdminMetric,
  AdminMetricGrid,
  AdminPage,
  AdminPageHeader,
  AdminSelectField,
  AdminTableLoading,
  AdminToolbar,
} from "@/components/admin/admin-ui";
import { Button, Card, DataTable, DataTableBody, DataTableHead, StatusBadge, StatusTone } from "@/components/ui";
import { formatClock, formatSize, JOB_ERRORS, JobStatus, lessonRequest } from "@/lib/lesson-api";

type Item = {
  id: string;
  tutorName: string;
  studentName: string;
  source: "LIVE" | "UPLOAD";
  status: "UPLOADING" | "UPLOADED" | "DELETED";
  createdAt: string;
  sizeBytes: number;
  durationSeconds: number | null;
  audioDeleted: boolean;
  job: { status: JobStatus; attempts: number; errorCode: string | null; progressSeconds: number; processingSeconds: number; model: string | null } | null;
};

type Settings = { maxMinutes: number; maxUploadMb: number; concurrency: number; retentionDays: number; earlyStartMinutes: number };

type Status = {
  queue: { queued: number; processing: number; completed: number; failed: number; cancelled: number; oldestQueuedAt: string | null };
  storage: { recordings: number; bytes: number; audioSeconds: number; freeDiskBytes: number };
  processingSeconds: number;
  asr: { ok: boolean; model?: string; device?: string; file_jobs_running?: number; file_jobs_failed?: number; last_error?: string | null };
  system: { totalMemoryBytes: number; freeMemoryBytes: number; cpuCount: number; apiMemoryBytes: number };
  settings: Settings;
};

const JOB: Record<JobStatus, { label: string; tone: StatusTone }> = {
  QUEUED: { label: "Đang chờ", tone: "info" },
  PROCESSING: { label: "Đang xử lý", tone: "warning" },
  COMPLETED: { label: "Hoàn thành", tone: "success" },
  FAILED: { label: "Thất bại", tone: "danger" },
  CANCELLED: { label: "Đã huỷ", tone: "neutral" },
};

const FIELDS: Array<[keyof Settings, string, number, number]> = [
  ["maxMinutes", "Thời lượng tối đa (phút)", 1, 240],
  ["maxUploadMb", "Dung lượng tối đa (MB)", 1, 1024],
  ["concurrency", "Số tác vụ chạy cùng lúc", 1, 4],
  ["retentionDays", "Lưu âm thanh (ngày)", 1, 365],
  ["earlyStartMinutes", "Mở buổi học sớm (phút)", 0, 120],
];

type Filter = "ALL" | JobStatus;

export default function AdminRecordingsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Không thực hiện được.");

  const refreshStatus = useCallback(() => {
    lessonRequest<Status>("/admin/recordings-status")
      .then((value) => {
        setStatus(value);
        setDraft((current) => current ?? value.settings);
      })
      .catch(fail);
  }, []);

  // The list is audited, so it is read on demand; only the counters poll.
  const refreshList = useCallback(() => {
    lessonRequest<Item[]>("/admin/recordings").then(setItems).catch(fail).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshList();
    const timer = setInterval(refreshStatus, 10_000);
    return () => clearInterval(timer);
  }, [refreshStatus, refreshList]);

  async function act(path: string) {
    setBusy(true);
    setError("");
    try {
      await lessonRequest(path, { method: "POST", body: "{}" });
      refreshList();
      refreshStatus();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await lessonRequest<Settings>("/admin/recording-settings", { method: "PATCH", body: JSON.stringify(draft) });
      setDraft(saved);
      setNotice("Đã lưu cấu hình.");
      refreshStatus();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const shown = items.filter((item) => filter === "ALL" || item.job?.status === filter);

  return (
    <AdminLayout active="recordings">
      <AdminPage>
        <AdminPageHeader description="Chỉ hiển thị thông tin vận hành. Quản trị viên không nghe và không đọc nội dung buổi học." title="Bản ghi & nhận diện giọng nói" />
        {error ? <AdminAlert>{error}</AdminAlert> : null}

        {status ? (
          <>
            <AdminMetricGrid>
              <AdminMetric icon="hourglass_top" label="Đang chờ / đang chạy" note={status.queue.oldestQueuedAt ? `Chờ lâu nhất từ ${new Date(status.queue.oldestQueuedAt).toLocaleTimeString("vi-VN")}` : "Không có hàng chờ"} value={`${status.queue.queued} / ${status.queue.processing}`} />
              <AdminMetric icon="task_alt" label="Hoàn thành / thất bại" note={`${status.queue.cancelled} tác vụ đã huỷ`} value={`${status.queue.completed} / ${status.queue.failed}`} />
              <AdminMetric icon="hard_drive" label="Âm thanh đang lưu" note={`${status.storage.recordings} bản · ${formatClock(status.storage.audioSeconds)} · ổ còn ${formatSize(status.storage.freeDiskBytes)}`} value={formatSize(status.storage.bytes)} />
              <AdminMetric icon="memory" label="Dịch vụ nhận diện" note={status.asr.ok ? `${status.asr.model ?? ""} · ${status.asr.device || "chưa nạp"} · lỗi: ${status.asr.file_jobs_failed ?? 0}${status.asr.last_error ? ` (${status.asr.last_error})` : ""}` : "Không kết nối được"} value={status.asr.ok ? "Hoạt động" : "Ngừng"} />
            </AdminMetricGrid>
            <p className="text-sm text-[var(--on-surface-variant)]">
              Máy chủ: RAM trống {formatSize(status.system.freeMemoryBytes)}/{formatSize(status.system.totalMemoryBytes)}, {status.system.cpuCount} luồng CPU, API dùng {formatSize(status.system.apiMemoryBytes)}. Tổng thời gian nhận diện {formatClock(status.processingSeconds)}.
            </p>
          </>
        ) : null}

        <AdminToolbar resultLabel={`${shown.length}/${items.length} bản ghi`}>
          <AdminSelectField<Filter>
            label="Trạng thái"
            onChange={setFilter}
            options={[{ label: "Tất cả", value: "ALL" }, ...Object.entries(JOB).map(([value, meta]) => ({ label: meta.label, value: value as Filter }))]}
            value={filter}
          />
          <Button onClick={() => { refreshList(); refreshStatus(); }} variant="outline">Tải lại</Button>
        </AdminToolbar>

        <DataTable tableClassName="min-w-[900px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Thời gian</th>
              <th className="px-5 py-4" scope="col">Gia sư / học viên</th>
              <th className="px-5 py-4" scope="col">Thời lượng · dung lượng</th>
              <th className="px-5 py-4" scope="col">Tác vụ</th>
              <th className="px-5 py-4" scope="col">Thao tác</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {loading ? (
              <AdminTableLoading colSpan={5} />
            ) : shown.length ? (
              shown.map((item) => (
                <tr key={item.id}>
                  <td className="px-5 py-4 text-sm tabular-nums">
                    {new Date(item.createdAt).toLocaleString("vi-VN")}
                    <span className="block text-xs text-[var(--on-surface-variant)]">{item.source === "LIVE" ? "Ghi trực tiếp" : "Tải tệp"} · {item.id.slice(0, 8)}</span>
                  </td>
                  <td className="px-5 py-4 text-sm">{item.tutorName}<span className="block text-xs text-[var(--on-surface-variant)]">{item.studentName}</span></td>
                  <td className="px-5 py-4 text-sm tabular-nums">
                    {item.durationSeconds ? formatClock(item.durationSeconds) : "—"} · {formatSize(item.sizeBytes)}
                    {item.audioDeleted ? <span className="block text-xs text-[var(--on-surface-variant)]">Âm thanh đã xoá</span> : null}
                  </td>
                  <td className="px-5 py-4 text-sm">
                    {item.job ? <StatusBadge tone={JOB[item.job.status].tone}>{JOB[item.job.status].label}</StatusBadge> : <StatusBadge>{item.status === "DELETED" ? "Đã xoá" : "Chưa tải xong"}</StatusBadge>}
                    {item.job ? (
                      <span className="mt-1 block text-xs text-[var(--on-surface-variant)]">
                        {item.job.attempts} lần thử · {item.job.processingSeconds}s{item.job.errorCode ? ` · ${JOB_ERRORS[item.job.errorCode] ?? item.job.errorCode}` : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">
                    {item.job && (item.job.status === "QUEUED" || item.job.status === "PROCESSING") ? (
                      <Button disabled={busy} onClick={() => { if (window.confirm("Huỷ tác vụ nhận diện này?")) void act(`/admin/recordings/${item.id}/cancel`); }} size="sm" variant="danger">Huỷ</Button>
                    ) : item.job && (item.job.status === "FAILED" || item.job.status === "CANCELLED") && !item.audioDeleted ? (
                      <Button disabled={busy} onClick={() => void act(`/admin/recordings/${item.id}/retry`)} size="sm" variant="outline">Thử lại</Button>
                    ) : null}
                  </td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={5} description="Chưa có bản ghi nào khớp." title="Không có bản ghi" />
            )}
          </DataTableBody>
        </DataTable>

        {draft ? (
          <Card>
            <h2 className="text-lg font-semibold">Giới hạn ghi âm và lưu trữ</h2>
            <form className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5" onSubmit={save}>
              {FIELDS.map(([key, label, min, max]) => (
                <label className="text-sm font-medium" key={key}>
                  {label}
                  <input
                    className="mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-3"
                    max={max}
                    min={min}
                    onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                    required
                    type="number"
                    value={draft[key]}
                  />
                </label>
              ))}
              <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-5">
                <Button isLoading={busy} type="submit">Lưu cấu hình</Button>
                {notice ? <span className="text-sm text-[var(--on-surface-variant)]" role="status">{notice}</span> : null}
              </div>
            </form>
          </Card>
        ) : null}
      </AdminPage>
    </AdminLayout>
  );
}
