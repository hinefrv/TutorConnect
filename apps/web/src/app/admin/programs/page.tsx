"use client";

import { useState, type FormEvent } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import { AdminPage, AdminPageHeader } from "@/components/admin/admin-ui";
import { input, Loaded, muted, useResource } from "@/components/programs/shared";
import { Badge, Button, Card, MetricCard } from "@/components/ui";
import { COURSE_STATE, money, send, type CourseState } from "@/lib/program-api";

type Overview = {
  policy: { cancelNoticeHours: number };
  stats: { programs: number; published: number; enrollments: number; learners: number; active: number; completed: number; completionRate: number | null; paid: number; refunded: number; platformFee: number };
  programs: Array<{ id: string; title: string; tutorName: string; subject: string | null; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; price: number; sessionCount: number; enrollments: number }>;
  enrollments: Array<{ id: string; title: string; tutorName: string; learnerName: string; state: CourseState; sessionCount: number; completed: number; upcoming: number; price: number; paid: number; refunded: number; platformFee: number; held: number; released: number; cancelReason: string | null }>;
  disputes: Array<{ id: string; title: string; learnerName: string; message: string; status: "OPEN" | "RESOLVED"; resolution: string | null }>;
  subjects: Array<{ id: string; name: string; category: string | null; isActive: boolean; programs: number; bookings: number }>;
};

/** An action on someone's course always records why. */
function Reasoned({ label, busy, onConfirm, danger }: { label: string; busy: boolean; onConfirm: (reason: string) => void; danger?: boolean }) {
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label={`Lý do: ${label}`} className={`${input} mt-0 min-w-0 flex-1 basis-56`} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Lý do (ít nhất 10 ký tự)" value={reason} />
      <Button disabled={busy || reason.trim().length < 10} onClick={() => onConfirm(reason.trim())} size="sm" variant={danger ? "danger" : "outline"}>{label}</Button>
    </div>
  );
}

export default function AdminProgramsPage() {
  const { data, error, busy, act } = useResource<Overview>("/admin/programs");

  const form = (run: (value: (name: string) => string) => Promise<unknown>) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    if (await act(() => run((name) => String(new FormData(element).get(name) ?? "").trim()))) element.reset();
  };

  return (
    <AdminLayout active="programs">
      <AdminPage>
        <AdminPageHeader description="Gói học dài hạn, học phí và khiếu nại. Không hiển thị bài làm, tài liệu hay bản ghi." title="Chương trình học" />
        <Loaded data={data} error={error}>
          {({ stats, programs, enrollments, disputes, subjects, policy }) => (
            <>
              <section aria-label="Thống kê" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <MetricCard icon="school" label="Chương trình đang mở" tone="info" value={`${stats.published}/${stats.programs}`} />
                <MetricCard icon="groups" label={`Người học · ${stats.enrollments} đăng ký`} tone="neutral" value={stats.learners} />
                <MetricCard icon="task_alt" label="Tỷ lệ hoàn thành (trên gói đã kết thúc)" tone="success" value={stats.completionRate === null ? "—" : `${Math.round(stats.completionRate * 100)}%`} />
                <MetricCard icon="payments" label={`Phí nền tảng · đã hoàn ${money(stats.refunded)}`} tone="warning" value={money(stats.platformFee)} />
              </section>

              <Card className="space-y-3">
                <h2 className="text-lg font-semibold">Khiếu nại</h2>
                {disputes.length ? disputes.map((item) => (
                  <div className="space-y-2 border-t border-[var(--outline-variant)] pt-3 text-sm" key={item.id}>
                    <p className="break-words"><span className="font-medium">{item.learnerName} · {item.title}:</span> {item.message}</p>
                    {item.status === "OPEN" ? (
                      <Reasoned busy={busy} label="Trả lời" onConfirm={(reason) => void act(() => send(`/admin/programs/disputes/${item.id}/resolve`, "POST", { reason }))} />
                    ) : (
                      <p className={muted}>Đã trả lời: {item.resolution}</p>
                    )}
                  </div>
                )) : <p className={muted}>Không có khiếu nại.</p>}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-semibold">Đăng ký học dài hạn</h2>
                <p className={muted}>Hoàn tiền từng buổi thực hiện ở trang Thanh toán &amp; rút tiền.</p>
                {enrollments.length ? enrollments.map((item) => (
                  <div className="space-y-2 border-t border-[var(--outline-variant)] pt-3 text-sm" key={item.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 break-words font-medium">{item.title} · {item.learnerName} học {item.tutorName}</span>
                      <Badge tone={COURSE_STATE[item.state].tone}>{COURSE_STATE[item.state].label}</Badge>
                    </div>
                    <p className={muted}>
                      {item.completed}/{item.sessionCount} buổi, còn {item.upcoming} · giá {money(item.price)} · đã thu {money(item.paid)} · đang giữ {money(item.held)} · đã trả gia sư {money(item.released)} · phí nền tảng {money(item.platformFee)} · đã hoàn {money(item.refunded)}
                    </p>
                    {item.cancelReason ? <p className={muted}>Lý do huỷ: {item.cancelReason}</p> : null}
                    {item.state === "ACTIVE" || item.state === "REGISTERED" ? (
                      <Reasoned busy={busy} danger label="Huỷ và hoàn buổi chưa học" onConfirm={(reason) => void act(() => send(`/admin/programs/enrollments/${item.id}/cancel`, "POST", { reason }))} />
                    ) : null}
                  </div>
                )) : <p className={muted}>Chưa có đăng ký.</p>}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-semibold">Chương trình và gói học</h2>
                {programs.map((item) => (
                  <div className="space-y-2 border-t border-[var(--outline-variant)] pt-3 text-sm" key={item.id}>
                    <p className="break-words">
                      <span className="font-medium">{item.title}</span> · {item.tutorName} · {item.subject ?? "chưa rõ môn"} · {item.sessionCount} buổi · {money(item.price)} · {item.enrollments} đăng ký · {item.status === "PUBLISHED" ? "đang mở" : item.status === "DRAFT" ? "bản nháp" : "đã đóng"}
                    </p>
                    {item.status === "PUBLISHED" ? <Reasoned busy={busy} danger label="Đóng đăng ký" onConfirm={(reason) => void act(() => send(`/admin/programs/${item.id}/archive`, "POST", { reason }))} /> : null}
                  </div>
                ))}
                {programs.length ? null : <p className={muted}>Chưa có chương trình.</p>}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-lg font-semibold">Môn học và danh mục giáo dục</h2>
                <ul className="divide-y divide-[var(--outline-variant)] text-sm">
                  {subjects.map((item) => (
                    <li className="flex flex-wrap items-center gap-x-3 py-2" key={item.id}>
                      <span className="min-w-0 flex-1 break-words">{item.name}{item.category ? ` · ${item.category}` : ""}</span>
                      <span className={muted}>{item.bookings} lịch · {item.programs} chương trình{item.isActive ? "" : " · đã tắt"}</span>
                      <button className="min-h-8 min-w-8 text-xs font-medium text-[var(--primary)]" disabled={busy} onClick={() => void act(() => send(`/admin/programs/subjects/${item.id}`, "PATCH", { name: item.name, category: item.category ?? undefined, isActive: !item.isActive }))} type="button">
                        {item.isActive ? "Tắt" : "Bật"}
                      </button>
                    </li>
                  ))}
                </ul>
                <form className="flex flex-wrap gap-2" onSubmit={form((value) => send("/admin/programs/subjects", "POST", { name: value("name"), category: value("category") || undefined }))}>
                  <input aria-label="Tên môn mới" className={`${input} mt-0 min-w-0 flex-1 basis-48`} maxLength={100} minLength={2} name="name" placeholder="Tên môn mới" required />
                  <input aria-label="Danh mục" className={`${input} mt-0 w-48`} maxLength={100} name="category" placeholder="Danh mục" />
                  <Button disabled={busy} type="submit" variant="outline">Thêm môn</Button>
                </form>
              </Card>

              <Card>
                <h2 className="text-lg font-semibold">Chính sách huỷ buổi trong gói</h2>
                <form className="mt-2 flex flex-wrap items-end gap-2 text-sm font-medium" onSubmit={(e) => { e.preventDefault(); const hours = Number(new FormData(e.currentTarget).get("hours")); void act(() => send("/admin/programs/policy", "PATCH", { cancelNoticeHours: hours })); }}>
                  <label>Người học huỷ sát hơn số giờ này vẫn trả phí<input className={input} defaultValue={policy.cancelNoticeHours} key={policy.cancelNoticeHours} max={168} min={0} name="hours" required type="number" /></label>
                  <Button disabled={busy} type="submit" variant="outline">Lưu</Button>
                </form>
              </Card>
            </>
          )}
        </Loaded>
      </AdminPage>
    </AdminLayout>
  );
}
