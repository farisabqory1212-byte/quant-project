import { useTerminal } from "../store/terminal";

export interface Envelope<T> {
  data: T;
  meta: { fresh?: boolean; ts?: number; provider?: string; mode?: string; hint?: string; building?: boolean };
}

async function request<T>(path: string, init?: RequestInit): Promise<Envelope<T>> {
  const t0 = performance.now();
  const res = await fetch(`/api${path}`, init);
  const ms = Math.round(performance.now() - t0);
  useTerminal.getState().setLatency(ms);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j?.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return res.json();
}

export const get = <T,>(path: string) => request<T>(path);

export const post = <T,>(path: string, body: unknown) =>
  request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const put = <T,>(path: string, body: unknown) =>
  request<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const patch = <T,>(path: string, body: unknown) =>
  request<T>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const del = <T,>(path: string) => request<T>(path, { method: "DELETE" });
