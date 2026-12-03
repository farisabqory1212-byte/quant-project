import { useCallback, useEffect, useRef, useState } from "react";
import { Envelope, get } from "../api/client";

export interface ApiState<T> {
  data: T | null;
  meta: Envelope<T>["meta"] | null;
  error: string | null;
  loading: boolean;
}

/**
 * Fetch hook with SWR-friendly semantics: shows whatever the backend has
 * instantly, keeps polling softly (soft=true skips the loading flicker)
 * when pollMs is set.
 */
export function useApi<T>(path: string | null, pollMs?: number) {
  const [state, setState] = useState<ApiState<T>>({
    data: null,
    meta: null,
    error: null,
    loading: !!path,
  });
  const alive = useRef(true);

  const load = useCallback(
    async (soft = false) => {
      if (!path) return;
      if (!soft) setState((s) => ({ ...s, loading: true }));
      try {
        const r = await get<T>(path);
        if (alive.current) setState({ data: r.data, meta: r.meta ?? null, error: null, loading: false });
      } catch (e) {
        if (alive.current) setState((s) => ({ ...s, error: (e as Error).message, loading: false }));
      }
    },
    [path],
  );

  useEffect(() => {
    alive.current = true;
    load();
    let id: number | undefined;
    if (pollMs) id = window.setInterval(() => load(true), pollMs);
    return () => {
      alive.current = false;
      if (id) window.clearInterval(id);
    };
  }, [load, pollMs]);

  return { ...state, refresh: load };
}
