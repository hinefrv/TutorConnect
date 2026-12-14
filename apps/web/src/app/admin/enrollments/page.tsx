"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AdminLayout } from "@/components/admin/admin-layout";
import {
  AdminAlert,
  AdminEmptyState,
  AdminPage,
  AdminPageHeader,
  AdminSearchField,
  AdminSelectField,
  AdminTableLoading,
  AdminToolbar,
  AdminUserCell,
} from "@/components/admin/admin-ui";
import { Badge, DataTable, DataTableBody, DataTableHead } from "@/components/ui";
import { AdminEnrollment, getAdminEnrollments } from "@/lib/admin-api";
import { getAccessToken } from "@/lib/auth-storage";
import { ENROLLMENT_STATUS, type EnrollmentStatus } from "@/lib/learning-api";
import { createSearchMatcher } from "@/lib/search-text";

type Filter = "ALL" | "OVERDUE" | EnrollmentStatus;

export default function AdminEnrollmentsPage() {
  const [items, setItems] = useState<AdminEnrollment[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;

    getAdminEnrollments(token)
      .then(setItems)
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Không thể tải đăng ký học."))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const matchesQuery = createSearchMatcher(query);
    return items.filter(
      (item) =>
        (filter === "ALL" || (filter === "OVERDUE" ? item.overdueBookingIds.length > 0 : item.status === filter)) &&
        matchesQuery(`${item.learner.fullName} ${item.learner.email} ${item.tutor.fullName} ${item.tutor.email}`),
    );
  }, [filter, items, query]);

  return (
    <AdminLayout active="enrollments">
      <AdminPage>
        <AdminPageHeader description="Mỗi dòng là một người học đang hoặc đã đăng ký với một gia sư. Trạng thái tính từ các buổi học." title="Đăng ký học" />

        {error ? <AdminAlert>{error}</AdminAlert> : null}

        <AdminToolbar resultLabel={`${filtered.length}/${items.length} đăng ký đang hiển thị`}>
          <AdminSearchField onChange={setQuery} placeholder="Tên hoặc email học viên, gia sư..." value={query} />
          <AdminSelectField<Filter>
            label="Trạng thái"
            onChange={setFilter}
            options={[
              { label: "Tất cả", value: "ALL" },
              { label: "Có buổi quá hạn", value: "OVERDUE" },
              ...(Object.keys(ENROLLMENT_STATUS) as EnrollmentStatus[]).map((value) => ({ label: ENROLLMENT_STATUS[value].label, value })),
            ]}
            value={filter}
          />
        </AdminToolbar>

        <DataTable tableClassName="min-w-[860px]">
          <DataTableHead>
            <tr>
              <th className="px-5 py-4" scope="col">Người học</th>
              <th className="px-5 py-4" scope="col">Gia sư</th>
              <th className="px-5 py-4" scope="col">Trạng thái</th>
              <th className="px-5 py-4" scope="col">Buổi (đã học/tổng)</th>
              <th className="px-5 py-4" scope="col">Xử lý</th>
            </tr>
          </DataTableHead>
          <DataTableBody>
            {loading ? (
              <AdminTableLoading colSpan={5} />
            ) : filtered.length ? (
              filtered.map((item) => (
                <tr className="transition hover:bg-[var(--surface-container-low)]" key={item.id}>
                  <td className="px-5 py-4">
                    <AdminUserCell email={item.learner.email} name={item.learner.fullName} />
                  </td>
                  <td className="px-5 py-4">
                    <AdminUserCell email={item.tutor.email} name={item.tutor.fullName} />
                  </td>
                  <td className="px-5 py-4">
                    <Badge tone={ENROLLMENT_STATUS[item.status].tone}>{ENROLLMENT_STATUS[item.status].label}</Badge>
                  </td>
                  <td className="px-5 py-4 text-sm font-black tabular-nums">
                    {item.completedSessions}/{item.totalSessions}
                  </td>
                  <td className="px-5 py-4 text-sm font-medium text-[var(--primary)]">
                    {item.overdueBookingIds.length ? (
                      <Link className="underline underline-offset-4" href={`/admin/bookings/${item.overdueBookingIds[0]}`}>
                        {item.overdueBookingIds.length} buổi quá hạn
                      </Link>
                    ) : item.latestBookingId ? (
                      <Link className="underline underline-offset-4" href={`/admin/bookings/${item.latestBookingId}`}>
                        Xem lịch
                      </Link>
                    ) : (
                      "-"
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <AdminEmptyState colSpan={5} description="Không có đăng ký nào khớp với bộ lọc." title="Không có đăng ký học" />
            )}
          </DataTableBody>
        </DataTable>
      </AdminPage>
    </AdminLayout>
  );
}
