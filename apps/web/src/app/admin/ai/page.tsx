"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import { AdminAlert, AdminEmptyState, AdminMetric, AdminMetricGrid, AdminPage, AdminPageHeader, AdminTableLoading } from "@/components/admin/admin-ui";
import { Button, Card, DataTable, DataTableBody, DataTableHead, StatusBadge, StatusTone } from "@/components/ui";
import { formatSize, JobStatus, lessonRequest } from "@/lib/lesson-api";
import { SUMMARY_ERRORS } from "@/lib/record-api";

type Settings = {
  enabled: boolean;
  autoSummarize: boolean;
  monthlyBudgetUsd: number;
  dailyLessonsPerTutor: number;
  transcriptRetentionDays: number;
  model: string;
  features: Record<string, boolean>;
  dailyLimits: Record<string, number>;
  guestDailyLimit: number;
};
type Overview = {
  lessons: { started: number; withJournal: number; published: number };
  jobs: {
    queued: number;
    processing: number;
    completed: number;
    failed: number;
    cancelled: number;
    successRate: number | null;
    items: Array<{ lessonId: string; bookingId: string; tutorName: string; status: JobStatus; attempts: number; errorCode: string | null; queuedAt: string }>;
  };
  usage: { model: string; models: string[]; configured: boolean; monthCostUsd: number; monthCalls: number; days: Array<{ day: string; calls: number; input: number; output: number; cost: number }> };
  settings: Settings;
  features: Array<{ feature: string; requests: number; errors: number; timeouts: number; inputTokens: number; outputTokens: number; costUsd: number; avgLatencyMs: number | null; p95LatencyMs: number | null }>;
  failures: Array<{ feature: string; errorCode: string; at: string }>;
  transcription: Partial<Record<JobStatus, number>>;
  index: { chunks: number; notEmbedded: number; sources: Record<string, number>; embedModel: string | null; lastIndexedAt: string | null };
  studySets: Record<string, number>;
  storage: { documents: number; documentBytes: number; recordings: number; recordingBytes: number };
  speechService: { status: string; model?: string; file_jobs_done?: number; file_jobs_failed?: number } | null;
};

const JOB: Record<JobStatus, { label: string; tone: StatusTone }> = {
  QUEUED: { label: "Đang chờ", tone: "info" },
  PROCESSING: { label: "Đang xử lý", tone: "warning" },
  COMPLETED: { label: "Hoàn thành", tone: "success" },
  FAILED: { label: "Thất bại", tone: "danger" },
  CANCELLED: { label: "Đã huỷ", tone: "neutral" },
};
const NUMBERS: Array<["monthlyBudgetUsd" | "dailyLessonsPerTutor" | "transcriptRetentionDays", string, number, string]> = [
  ["monthlyBudgetUsd", "Ngân sách mỗi tháng (USD)", 10000, "0.01"],
  ["dailyLessonsPerTutor", "Số buổi/gia sư trong 24 giờ", 1000, "1"],
  ["transcriptRetentionDays", "Lưu bản chép lời (ngày, 0 = không xoá)", 3650, "1"],
];
const usd = (value: number) => `$${value.toFixed(4)}`;
const FEATURES: Record<string, string> = {
  lesson_summary: "Tóm tắt bài giảng",
  chat: "Trợ lý tư vấn",
  study_chat: "Trợ lý học tập (hỏi đáp bài giảng)",
  quiz: "Soạn quiz",
  flashcards: "Soạn flashcard",
  mindmap: "Sơ đồ tư duy",
  plan_explain: "Diễn giải kế hoạch ôn",
};
const SOURCE_TYPES: Record<string, string> = { transcript: "bản chép lời", journal: "nhật ký", note: "ghi chú", file: "tài liệu" };
const number = (value: number) => value.toLocaleString("vi-VN");
const seconds = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);

export default function AdminAiPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Không thực hiện được.");

  // Each read is written to the audit log, so there is no background polling.
  const load = useCallback(() => {
    lessonRequest<Overview>("/admin/ai")
      .then((value) => {
        setData(value);
        setDraft((current) => current ?? value.settings);
      })
      .catch(fail);
  }, []);

  useEffect(() => load(), [load]);

  async function act(path: string, init: RequestInit) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await lessonRequest(path, init);
      load();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await act("/admin/ai/settings", { method: "PATCH", body: JSON.stringify(draft) })) setNotice("Đã lưu cấu hình.");
  }

  return (
    <AdminLayout active="ai">
      <AdminPage>
        <AdminPageHeader description="Cấu hình, hạn mức, chi phí và vận hành. Quản trị viên không đọc bản chép lời, tài liệu hay câu hỏi của người dùng." title="Quản lý AI" />
        {error ? <AdminAlert>{error}</AdminAlert> : null}
        {data && !data.usage.configured ? <AdminAlert>Máy chủ chưa có ANTHROPIC_API_KEY nên các chức năng dùng Claude không chạy.</AdminAlert> : null}

        {data ? (
          <AdminMetricGrid>
            <AdminMetric icon="menu_book" label="Bài giảng đã bắt đầu" note={`${data.lessons.withJournal} có nhật ký · ${data.lessons.published} đã công bố`} value={String(data.lessons.started)} />
            <AdminMetric
              icon="task_alt"
              label="Tỷ lệ tóm tắt thành công"
              note={`${data.jobs.completed} xong · ${data.jobs.failed} lỗi · ${data.jobs.queued + data.jobs.processing} đang chờ`}
              value={data.jobs.successRate === null ? "—" : `${Math.round(data.jobs.successRate * 100)}%`}
            />
            <AdminMetric icon="payments" label="Chi phí ước tính tháng này" note={`Ngân sách $${data.settings.monthlyBudgetUsd} · ${data.usage.monthCalls} lượt gọi`} value={usd(data.usage.monthCostUsd)} />
            <AdminMetric icon="auto_awesome" label="Mô hình" note="Đổi ở phần cấu hình bên dưới" value={data.usage.model} />
          </AdminMetricGrid>
        ) : null}

        <div><Button onClick={load} variant="outline">Tải lại</Button></div>

        <DataTable tableClassName="min-w-[760px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Thời gian</th>
              <th className="px-5 py-4" scope="col">Gia sư</th>
              <th className="px-5 py-4" scope="col">Tác vụ</th>
              <th className="px-5 py-4" scope="col">Thao tác</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {!data ? (
              <AdminTableLoading colSpan={4} />
            ) : data.jobs.items.length ? (
              data.jobs.items.map((job) => (
                <tr key={job.lessonId}>
                  <td className="px-5 py-4 text-sm tabular-nums">
                    {new Date(job.queuedAt).toLocaleString("vi-VN")}
                    <span className="block text-xs text-[var(--on-surface-variant)]">Lịch {job.bookingId.slice(0, 8)}</span>
                  </td>
                  <td className="px-5 py-4 text-sm">{job.tutorName}</td>
                  <td className="px-5 py-4 text-sm">
                    <StatusBadge tone={JOB[job.status].tone}>{JOB[job.status].label}</StatusBadge>
                    <span className="mt-1 block text-xs text-[var(--on-surface-variant)]">
                      {job.attempts} lần thử{job.errorCode && job.status !== "COMPLETED" ? ` · ${SUMMARY_ERRORS[job.errorCode] ?? job.errorCode}` : ""}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">
                    {job.status === "QUEUED" || job.status === "PROCESSING" ? (
                      <Button disabled={busy} onClick={() => void act(`/admin/ai/jobs/${job.lessonId}/cancel`, { method: "POST", body: "{}" })} size="sm" variant="danger">Huỷ</Button>
                    ) : job.status === "FAILED" || job.status === "CANCELLED" ? (
                      <Button disabled={busy} onClick={() => void act(`/admin/ai/jobs/${job.lessonId}/retry`, { method: "POST", body: "{}" })} size="sm" variant="outline">Thử lại</Button>
                    ) : null}
                  </td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={4} description="Chưa có tác vụ tóm tắt nào." title="Không có tác vụ" />
            )}
          </DataTableBody>
        </DataTable>

        {data?.usage.days.length ? (
          <Card>
            <h2 className="text-lg font-semibold">Token và chi phí theo ngày</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm tabular-nums">
                <thead>
                  <tr className="text-[var(--on-surface-variant)]">
                    {["Ngày", "Lượt gọi", "Token vào", "Token ra", "Chi phí"].map((title) => <th className="py-1 font-medium" key={title} scope="col">{title}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.usage.days.map((day) => (
                    <tr key={day.day}>
                      <td className="py-1">{day.day}</td>
                      <td>{day.calls}</td>
                      <td>{day.input.toLocaleString("vi-VN")}</td>
                      <td>{day.output.toLocaleString("vi-VN")}</td>
                      <td>{usd(day.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {data ? (
          <Card>
            <h2 className="text-lg font-semibold">Theo chức năng trong tháng</h2>
            {data.features.length ? (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm tabular-nums">
                  <thead>
                    <tr className="text-[var(--on-surface-variant)]">
                      {["Chức năng", "Yêu cầu", "Lỗi", "Quá giờ", "Token vào", "Token ra", "Chi phí", "Trễ TB / p95"].map((title) => <th className="py-1 pr-3 font-medium" key={title} scope="col">{title}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.features.map((row) => (
                      <tr key={row.feature}>
                        <th className="py-1 pr-3 font-medium" scope="row">{FEATURES[row.feature] ?? row.feature}</th>
                        <td>{row.requests}</td>
                        <td>{row.errors}</td>
                        <td>{row.timeouts}</td>
                        <td>{number(row.inputTokens)}</td>
                        <td>{number(row.outputTokens)}</td>
                        <td>{usd(row.costUsd)}</td>
                        <td>{seconds(row.avgLatencyMs)} / {seconds(row.p95LatencyMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[var(--on-surface-variant)]">Chưa có yêu cầu nào trong tháng.</p>
            )}
            {data.failures.length ? (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-medium">Lỗi gần đây ({data.failures.length})</summary>
                <ul className="mt-2 space-y-1">
                  {data.failures.map((item, i) => (
                    <li key={i}>{new Date(item.at).toLocaleString("vi-VN")} · {FEATURES[item.feature] ?? item.feature} · {item.errorCode}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Card>
        ) : null}

        {data ? (
          <Card>
            <h2 className="text-lg font-semibold">Chỉ mục tìm kiếm, hàng đợi và dung lượng</h2>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-medium">Chỉ mục RAG</dt>
                <dd>
                  {number(data.index.chunks)} đoạn · {data.index.notEmbedded} chưa có embedding
                  <br />
                  {Object.entries(data.index.sources).map(([type, total]) => `${total} ${SOURCE_TYPES[type] ?? type}`).join(" · ") || "Chưa có nguồn nào"}
                  <br />
                  {data.index.embedModel ?? "Chưa có mô hình"}
                  {data.index.lastIndexedAt ? ` · cập nhật ${new Date(data.index.lastIndexedAt).toLocaleString("vi-VN")}` : ""}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Nhận diện giọng nói (chạy tại máy chủ)</dt>
                <dd>
                  {data.speechService ? `Đang chạy · ${data.speechService.model ?? ""} · ${data.speechService.file_jobs_done ?? 0} tệp xong, ${data.speechService.file_jobs_failed ?? 0} lỗi từ lúc bật` : "Không kết nối được dịch vụ"}
                  <br />
                  Hàng đợi: {data.transcription.QUEUED ?? 0} chờ · {data.transcription.PROCESSING ?? 0} đang chạy · {data.transcription.COMPLETED ?? 0} xong · {data.transcription.FAILED ?? 0} lỗi
                </dd>
              </div>
              <div>
                <dt className="font-medium">Bộ ôn tập đã lưu</dt>
                <dd>{data.studySets.QUIZ ?? 0} quiz · {data.studySets.FLASHCARDS ?? 0} flashcard · {data.studySets.MINDMAP ?? 0} sơ đồ</dd>
              </div>
              <div>
                <dt className="font-medium">Dung lượng lưu trữ</dt>
                <dd>
                  {data.storage.recordings} bản ghi âm · {formatSize(data.storage.recordingBytes)}
                  <br />
                  {data.storage.documents} tài liệu · {formatSize(data.storage.documentBytes)}
                </dd>
              </div>
            </dl>
            <Button className="mt-3" disabled={busy} onClick={() => void act("/admin/ai/index/rebuild", { method: "POST", body: "{}" })} size="sm" variant="outline">
              Lập lại chỉ mục
            </Button>
          </Card>
        ) : null}

        {draft ? (
          <Card>
            <h2 className="text-lg font-semibold">Cấu hình, hạn mức và lưu trữ</h2>
            <form className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3" onSubmit={save}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} type="checkbox" /> Bật AI (bỏ chọn để tắt khẩn cấp mọi chức năng dùng Claude)
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input checked={draft.autoSummarize} onChange={(e) => setDraft({ ...draft, autoSummarize: e.target.checked })} type="checkbox" /> Tự tóm tắt khi chép lời xong (vẫn cần đủ đồng ý)
              </label>
              <label className="text-sm font-medium">
                Mô hình Claude
                <select className="mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3" onChange={(e) => setDraft({ ...draft, model: e.target.value })} value={draft.model}>
                  {data?.usage.models.map((model) => <option key={model} value={model}>{model || "Theo cấu hình máy chủ"}</option>)}
                </select>
              </label>
              <fieldset className="sm:col-span-3">
                <legend className="text-sm font-semibold">Chức năng và hạn mức mỗi tài khoản trong 24 giờ</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {Object.entries(FEATURES).map(([key, label]) => (
                    <div className="flex items-center gap-3 text-sm" key={key}>
                      <label className="flex min-w-0 flex-1 items-center gap-2">
                        <input checked={draft.features[key]} onChange={(e) => setDraft({ ...draft, features: { ...draft.features, [key]: e.target.checked } })} type="checkbox" /> {label}
                      </label>
                      <input
                        aria-label={`Hạn mức ${label}`}
                        className="h-9 w-24 rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-2 tabular-nums"
                        max={100000}
                        min={0}
                        onChange={(e) => setDraft({ ...draft, dailyLimits: { ...draft.dailyLimits, [key]: Number(e.target.value) } })}
                        required
                        type="number"
                        value={draft.dailyLimits[key]}
                      />
                    </div>
                  ))}
                </div>
              </fieldset>
              <label className="text-sm font-medium">
                Khách chưa đăng nhập (tổng lượt/24 giờ)
                <input className="mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-3" max={1000000} min={0} onChange={(e) => setDraft({ ...draft, guestDailyLimit: Number(e.target.value) })} required type="number" value={draft.guestDailyLimit} />
              </label>
              {NUMBERS.map(([key, label, max, step]) => (
                <label className="text-sm font-medium" key={key}>
                  {label}
                  <input
                    className="mt-1 h-10 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-3"
                    max={max}
                    min={0}
                    onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
                    required
                    step={step}
                    type="number"
                    value={draft[key]}
                  />
                </label>
              ))}
              <div className="flex items-center gap-3 sm:col-span-3">
                <Button isLoading={busy} type="submit">Lưu cấu hình</Button>
                {notice ? <span className="text-sm text-[var(--on-surface-variant)]" role="status">{notice}</span> : null}
              </div>
            </form>
            <p className="mt-2 text-xs text-[var(--on-surface-variant)]">Thời hạn lưu âm thanh đặt ở trang “Bản ghi &amp; nhận diện”.</p>
          </Card>
        ) : null}
      </AdminPage>
    </AdminLayout>
  );
}
