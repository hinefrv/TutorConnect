"use client";

import { useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import {
  AdminActionDialog,
  AdminAlert,
  AdminEmptyState,
  AdminPage,
  AdminPageHeader,
  AdminPager,
  AdminSearchField,
  AdminSelectField,
  AdminTableLoading,
  AdminToolbar,
} from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { Button, DataTable, DataTableBody, DataTableHead, StatusBadge } from "@/components/ui";
import { AdminReview, getAdminReviews, hideAdminReview, restoreAdminReview } from "@/lib/admin-api";
import { getAccessToken } from "@/lib/auth-storage";

type Visibility = "ALL" | "VISIBLE" | "HIDDEN";
type Rating = "ALL" | "1" | "2" | "3" | "4" | "5";

export default function AdminReviewsPage() {
  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("ALL");
  const [rating, setRating] = useState<Rating>("ALL");
  const [target, setTarget] = useState<AdminReview | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState("");
  const list = useAdminList<AdminReview>(getAdminReviews, { q: query.trim(), visibility, rating });
  const error = actionError || list.error;

  async function apply(review: AdminReview) {
    const token = getAccessToken();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      if (review.hidden) await restoreAdminReview(token, review.id);
      else await hideAdminReview(token, review.id, reason.trim());
      list.reload();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể cập nhật đánh giá.");
    } finally {
      setBusy(false);
      setTarget(null);
      setReason("");
    }
  }

  return (
    <AdminLayout active="reviews">
      <AdminPage>
        <AdminPageHeader description="Ẩn đánh giá vi phạm khỏi hồ sơ công khai và điểm trung bình. Đánh giá bị ẩn vẫn khôi phục được." title="Kiểm duyệt đánh giá" />

        {error ? <AdminAlert>{error}</AdminAlert> : null}

        <AdminToolbar resultLabel={`${list.total} đánh giá phù hợp`}>
          <AdminSearchField onChange={setQuery} placeholder="Nội dung, học viên, gia sư..." value={query} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <AdminSelectField<Visibility>
              label="Hiển thị"
              onChange={setVisibility}
              options={[
                { label: "Tất cả", value: "ALL" },
                { label: "Đang hiển thị", value: "VISIBLE" },
                { label: "Đã ẩn", value: "HIDDEN" },
              ]}
              value={visibility}
            />
            <AdminSelectField<Rating>
              label="Số sao"
              onChange={setRating}
              options={[{ label: "Tất cả", value: "ALL" }, ...(["1", "2", "3", "4", "5"] as const).map((value) => ({ label: `${value} sao`, value }))]}
              value={rating}
            />
          </div>
        </AdminToolbar>

        <DataTable tableClassName="min-w-[860px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Đánh giá</th>
              <th className="px-5 py-4" scope="col">Học viên → Gia sư</th>
              <th className="px-5 py-4" scope="col">Ngày</th>
              <th className="px-5 py-4" scope="col">Trạng thái</th>
              <th className="px-5 py-4 text-right" scope="col">Thao tác</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {list.loading ? (
              <AdminTableLoading colSpan={5} />
            ) : list.items.length ? (
              list.items.map((review) => (
                <tr className="transition hover:bg-[var(--surface-container-low)]" key={review.id}>
                  <td className="max-w-md px-5 py-4">
                    <p className="text-sm font-black">{review.rating}/5 sao</p>
                    <p className="mt-1 break-words text-sm text-[var(--on-surface-variant)]">{review.comment || "Không có nhận xét"}</p>
                  </td>
                  <td className="px-5 py-4 text-sm font-semibold">
                    {review.studentName} → {review.tutorName}
                  </td>
                  <td className="px-5 py-4 text-sm tabular-nums">{new Date(review.createdAt).toLocaleDateString("vi-VN")}</td>
                  <td className="px-5 py-4">
                    <StatusBadge tone={review.hidden ? "danger" : "success"}>{review.hidden ? "Đã ẩn" : "Hiển thị"}</StatusBadge>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <Button disabled={busy} onClick={() => (review.hidden ? void apply(review) : setTarget(review))} size="md" variant={review.hidden ? "outline" : "danger"}>
                      {review.hidden ? "Khôi phục" : "Ẩn"}
                    </Button>
                  </td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={5} description="Chưa có đánh giá nào khớp với bộ lọc." title="Không có đánh giá" />
            )}
          </DataTableBody>
        </DataTable>
        <AdminPager loading={list.loading} onPage={list.setPage} page={list.page} pageCount={list.pageCount} total={list.total} />

        <AdminActionDialog
          busy={busy}
          confirmLabel="Ẩn đánh giá"
          description="Đánh giá sẽ biến mất khỏi hồ sơ công khai và không còn tính vào điểm trung bình."
          note={reason}
          noteLabel="Lý do ẩn"
          noteRequired
          onCancel={() => {
            setTarget(null);
            setReason("");
          }}
          onConfirm={() => target && void apply(target)}
          onNoteChange={setReason}
          open={Boolean(target)}
          title="Ẩn đánh giá"
          tone="danger"
        />
      </AdminPage>
    </AdminLayout>
  );
}
