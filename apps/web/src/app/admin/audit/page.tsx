"use client";

import { useState } from "react";
import { useAdminList } from "@/components/admin/use-admin-list";
import { AdminLayout } from "@/components/admin/admin-layout";
import {
  AdminAlert,
  AdminEmptyState,
  AdminPage,
  AdminPageHeader,
  AdminPager,
  AdminSearchField,
  AdminSelectField,
  AdminTableLoading,
  AdminToolbar,
  AdminUserCell,
} from "@/components/admin/admin-ui";
import { DataTable, DataTableBody, DataTableHead } from "@/components/ui";
import { AdminAuditLog, getAdminAuditLogs } from "@/lib/admin-api";

const ACTIONS: Record<string, string> = {
  BOOKINGS_VIEWED: "Xem danh sách lịch đặt",
  PAYMENTS_VIEWED: "Xem danh sách thanh toán",
  USERS_VIEWED: "Xem danh sách người dùng",
  SUMMARY_VIEWED: "Xem tổng quan",
  ENROLLMENTS_VIEWED: "Xem đăng ký học",
  TUTOR_APPROVED: "Duyệt gia sư",
  TUTOR_REJECTED: "Từ chối gia sư",
  DOCUMENT_APPROVED: "Duyệt giấy tờ",
  DOCUMENT_REJECTED: "Từ chối giấy tờ",
  USER_SUSPENDED: "Khóa tài khoản",
  USER_UNSUSPENDED: "Mở khóa tài khoản",
  PAYMENT_REFUNDED: "Hoàn tiền",
  WITHDRAWAL_PROCESSING: "Xử lý rút tiền",
  WITHDRAWAL_PAID: "Đã chi rút tiền",
  WITHDRAWAL_REJECTED: "Từ chối rút tiền",
  BOOKING_CANCELLED_BY_ADMIN: "Admin hủy lịch",
  RECORDINGS_VIEWED: "Xem danh sách bản ghi",
  AI_OPERATIONS_VIEWED: "Xem vận hành AI",
  SUMMARY_RETRIED: "Chạy lại tóm tắt",
  SUMMARY_CANCELLED: "Huỷ tóm tắt",
  TRANSCRIPTION_RETRIED: "Chạy lại nhận diện",
  TRANSCRIPTION_CANCELLED: "Hủy tác vụ nhận diện",
  SETTINGS_UPDATED: "Đổi cấu hình",
  PROGRAMS_VIEWED: "Xem chương trình học",
  PROGRAM_ARCHIVED: "Đóng chương trình học",
  PROGRAM_CANCELLED_BY_ADMIN: "Huỷ gói học",
  PROGRAM_DISPUTE_RESOLVED: "Xử lý khiếu nại gói học",
  SUBJECT_SAVED: "Lưu môn học",
  FAMILY_VIEWED: "Xem phụ huynh và liên kết",
  FAMILY_LINK_VERIFIED: "Xác minh liên kết phụ huynh",
  FAMILY_LINK_REJECTED: "Từ chối liên kết phụ huynh",
  FAMILY_LINK_REVOKED: "Gỡ liên kết phụ huynh",
  FAMILY_REQUEST_RESOLVED: "Xử lý yêu cầu gia đình",
  LEARNER_BIRTHDATE_CORRECTED: "Sửa ngày sinh người học",
  DOCUMENT_VIEWED: "Xem giấy tờ định danh",
  REVIEW_HIDDEN: "Ẩn đánh giá",
  REVIEW_RESTORED: "Khôi phục đánh giá",
  ANNOUNCEMENT_SENT: "Gửi thông báo hệ thống",
};

type Kind = "CHANGES" | "ALL";

export default function AdminAuditPage() {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("CHANGES");
  const list = useAdminList<AdminAuditLog>(getAdminAuditLogs, { q: query.trim(), changesOnly: String(kind === "CHANGES") });

  return (
    <AdminLayout active="audit">
      <AdminPage>
        <AdminPageHeader description="Mọi thao tác quản trị, mới nhất trước." title="Nhật ký thao tác" />

        {list.error ? <AdminAlert>{list.error}</AdminAlert> : null}

        <AdminToolbar resultLabel={`${list.total} dòng phù hợp`}>
          <AdminSearchField onChange={setQuery} placeholder="Người thực hiện hoặc loại đối tượng..." value={query} />
          <AdminSelectField<Kind>
            label="Loại"
            onChange={setKind}
            options={[
              { label: "Chỉ thay đổi dữ liệu", value: "CHANGES" },
              { label: "Gồm cả lượt xem", value: "ALL" },
            ]}
            value={kind}
          />
        </AdminToolbar>

        <DataTable tableClassName="min-w-[860px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Thời gian</th>
              <th className="px-5 py-4" scope="col">Người thực hiện</th>
              <th className="px-5 py-4" scope="col">Thao tác</th>
              <th className="px-5 py-4" scope="col">Đối tượng</th>
              <th className="px-5 py-4" scope="col">Lý do</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {list.loading ? (
              <AdminTableLoading colSpan={5} />
            ) : list.items.length ? (
              list.items.map((log) => (
                <tr className="transition hover:bg-[var(--surface-container-low)]" key={log.id}>
                  <td className="px-5 py-4 text-sm tabular-nums">{new Date(log.createdAt).toLocaleString("vi-VN")}</td>
                  <td className="px-5 py-4">
                    <AdminUserCell email={log.actor.email} name={log.actor.fullName} />
                  </td>
                  <td className="px-5 py-4 text-sm font-semibold">{ACTIONS[log.action] ?? log.action}</td>
                  <td className="px-5 py-4 text-sm">
                    {log.resourceType}
                    {log.resourceId ? <span className="block font-mono text-xs text-[var(--on-surface-variant)]">{log.resourceId.slice(0, 8)}</span> : null}
                  </td>
                  <td className="px-5 py-4 text-sm">{log.reason || "-"}</td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={5} description="Chưa có thao tác nào khớp." title="Nhật ký trống" />
            )}
          </DataTableBody>
        </DataTable>
        <AdminPager loading={list.loading} onPage={list.setPage} page={list.page} pageCount={list.pageCount} total={list.total} />
      </AdminPage>
    </AdminLayout>
  );
}
