"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api, errorMessage, type Query } from "./api";

/**
 * Load data from a GET endpoint. Keeps the previous data visible while refetching
 * (no skeleton flash). Pass `null` as path to skip loading.
 */
export function useApi<T>(path: string | null, query?: Query) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const queryKey = JSON.stringify(query ?? {});
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const result = await api<T>(path, { query: JSON.parse(queryKey) as Query });
      if (id === seq.current) {
        setData(result);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError(errorMessage(e));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path, queryKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetching on dependency change
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}
