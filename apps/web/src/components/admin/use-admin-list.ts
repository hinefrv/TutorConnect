"use client";

import { useCallback, useEffect, useState } from "react";
import type { ListParams, Paged } from "@/lib/admin-api";
import { getAccessToken } from "@/lib/auth-storage";

/**
 * A server-side paged admin table: filters and page live here, the API does the
 * filtering. Changing a filter returns to the first page; typing waits briefly.
 */
export function useAdminList<T>(load: (token: string, params: ListParams) => Promise<Paged<T>>, filters: ListParams) {
  const filterKey = JSON.stringify(filters);
  const [pageState, setPageState] = useState({ filterKey, page: 1 });
  const page = pageState.filterKey === filterKey ? pageState.page : 1;
  const [revision, setRevision] = useState(0);
  const requestKey = `${filterKey}|${page}|${revision}`;
  const [result, setResult] = useState<{ key: string; data: Paged<T> | null; error: string }>({ key: "", data: null, error: "" });

  useEffect(() => {
    let stale = false;
    const timer = window.setTimeout(() => {
      const token = getAccessToken();
      if (!token) return;
      load(token, { ...(JSON.parse(filterKey) as ListParams), page })
        .then((data) => {
          if (!stale) setResult({ key: requestKey, data, error: "" });
        })
        .catch((error) => {
          if (!stale) setResult({ key: requestKey, data: null, error: error instanceof Error ? error.message : "Không thể tải dữ liệu." });
        });
    }, 250);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [filterKey, load, page, requestKey]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const data = result.data;
  return {
    items: data?.items ?? [],
    total: data?.total ?? 0,
    page,
    pageCount: data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1,
    loading: result.key !== requestKey,
    error: result.key === requestKey ? result.error : "",
    setPage: (next: number) => setPageState({ filterKey, page: next }),
    reload,
  };
}
