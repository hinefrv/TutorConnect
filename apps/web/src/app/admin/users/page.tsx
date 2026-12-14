"use client";

import { useState } from "react";
import { useAdminList } from "@/components/admin/use-admin-list";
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
  AdminUserCell,
  UserStatusBadge,
} from "@/components/admin/admin-ui";
import { Avatar, Button, DataTable, DataTableBody, DataTableHead } from "@/components/ui";
import { AdminUser, getAdminUsers, suspendAdminUser, unsuspendAdminUser } from "@/lib/admin-api";
import { getAccessToken } from "@/lib/auth-storage";
import { STAGE_LABELS, type LifecycleStage } from "@/lib/learning-api";

type RoleFilter = "ALL" | AdminUser["role"];
type SegmentFilter = "ALL" | "PARENT" | LifecycleStage;
type StatusFilter = "ALL" | AdminUser["status"];

const ROLE_NAMES: Record<AdminUser["role"], string> = {
  STUDENT: "Khách học",
  TUTOR: "Gia sư",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
};

export default function AdminUsersPage() {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<RoleFilter>("ALL");
  const [segment, setSegment] = useState<SegmentFilter>("ALL");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [actionError, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useAdminList<AdminUser>(getAdminUsers, { q: query.trim(), role, segment, status });
  const error = actionError || list.error;

  async function changeStatus() {
    const token = getAccessToken();
    if (!token || !target) return;
    const suspended = target.status === "SUSPENDED";

    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (suspended) await unsuspendAdminUser(token, target.id);
      else await suspendAdminUser(token, target.id, reason.trim());
      list.reload();
      setNotice(suspended ? `Đã mở khóa ${target.fullName}.` : `Đã khóa ${target.fullName}.`);
      setTarget(null);
      setReason("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể cập nhật tài khoản.");
      setTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminLayout active="users">
      <AdminPage>
        <AdminPageHeader description="Tài khoản, trạng thái nghiệp vụ Member/Student và khóa hoặc mở khóa." title="Quản lý người dùng" />

        {error ? <AdminAlert>{error}</AdminAlert> : null}
        {notice ? <AdminAlert tone="success">{notice}</AdminAlert> : null}

        <AdminToolbar resultLabel={`${list.total} tài khoản phù hợp`}>
          <AdminSearchField onChange={setQuery} placeholder="Tên, email, số điện thoại..." value={query} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <AdminSelectField<RoleFilter>
              label="Vai trò"
              onChange={setRole}
              options={[{ label: "Tất cả", value: "ALL" }, ...(Object.keys(ROLE_NAMES) as AdminUser["role"][]).map((value) => ({ label: ROLE_NAMES[value], value }))]}
              value={role}
            />
            <AdminSelectField<SegmentFilter>
              label="Nhóm nghiệp vụ"
              onChange={setSegment}
              options={[
                { label: "Tất cả", value: "ALL" },
                ...(Object.keys(STAGE_LABELS) as LifecycleStage[]).map((value) => ({ label: STAGE_LABELS[value], value })),
                { label: "Phụ huynh", value: "PARENT" },
              ]}
              value={segment}
            />
            <AdminSelectField<StatusFilter>
              label="Tài khoản"
              onChange={setStatus}
              options={[
                { label: "Tất cả", value: "ALL" },
                { label: "Đang hoạt động", value: "ACTIVE" },
                { label: "Chờ xác minh email", value: "PENDING_EMAIL_VERIFICATION" },
                { label: "Đã khóa", value: "SUSPENDED" },
              ]}
              value={status}
            />
          </div>
        </AdminToolbar>

        <DataTable tableClassName="min-w-[1040px] [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Người dùng</th>
              <th className="px-5 py-4" scope="col">Vai trò</th>
              <th className="px-5 py-4" scope="col">Nghiệp vụ</th>
              <th className="px-5 py-4" scope="col">Trạng thái</th>
              <th className="px-5 py-4" scope="col">Lịch đặt</th>
              <th className="px-5 py-4" scope="col">Thao tác</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {list.loading ? (
              <AdminTableLoading colSpan={6} />
            ) : list.items.length ? (
              list.items.map((user) => (
                <tr className="transition hover:bg-[var(--surface-container-low)]" key={user.id}>
                  <td className="px-5 py-4">
                    <AdminUserCell avatar={<Avatar name={user.fullName} />} email={user.email} name={user.fullName} />
                  </td>
                  <td className="px-5 py-4 text-sm font-medium">{ROLE_NAMES[user.role]}</td>
                  <td className="px-5 py-4 text-sm font-medium">{user.lifecycleStage ? STAGE_LABELS[user.lifecycleStage] : "-"}</td>
                  <td className="px-5 py-4">
                    <UserStatusBadge status={user.status} verified={Boolean(user.emailVerifiedAt)} />
                  </td>
                  <td className="px-5 py-4 text-sm font-black tabular-nums">
                    {user.bookingCount}
                    {user.wallet ? <span className="block text-xs font-semibold text-[var(--on-surface-variant)]">Ví: {Number(user.wallet.available).toLocaleString("vi-VN")}đ</span> : null}
                  </td>
                  <td className="px-5 py-4">
                    {user.role === "SUPER_ADMIN" ? (
                      "-"
                    ) : (
                      <Button onClick={() => setTarget(user)} size="sm" variant={user.status === "SUSPENDED" ? "outline" : "danger"}>
                        {user.status === "SUSPENDED" ? "Mở khóa" : "Khóa"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={6} description="Không có tài khoản nào khớp với bộ lọc." title="Không tìm thấy người dùng" />
            )}
          </DataTableBody>
        </DataTable>
        <AdminPager loading={list.loading} onPage={list.setPage} page={list.page} pageCount={list.pageCount} total={list.total} />

        <AdminActionDialog
          busy={busy}
          confirmLabel={target?.status === "SUSPENDED" ? "Mở khóa" : "Khóa tài khoản"}
          description={
            target?.status === "SUSPENDED"
              ? `${target.fullName} sẽ đăng nhập lại được.`
              : `${target?.fullName} bị đăng xuất và không dùng được tài khoản cho đến khi được mở khóa.`
          }
          note={reason}
          noteLabel={target?.status === "SUSPENDED" ? "Ghi chú (không bắt buộc)" : "Lý do khóa"}
          noteRequired={target?.status !== "SUSPENDED"}
          onCancel={() => {
            setTarget(null);
            setReason("");
          }}
          onConfirm={changeStatus}
          onNoteChange={setReason}
          open={Boolean(target)}
          title={target?.status === "SUSPENDED" ? "Mở khóa tài khoản" : "Khóa tài khoản"}
          tone={target?.status === "SUSPENDED" ? "primary" : "danger"}
        />
      </AdminPage>
    </AdminLayout>
  );
}
