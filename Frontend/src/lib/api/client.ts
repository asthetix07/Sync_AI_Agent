/**
 * Shared HTTP client utilities for Next.js API proxy calls.
 * All requests include `credentials: "include"` and silently attempt
 * a single token refresh via /api/auth/refresh on 401 responses.
 */

let _refreshPromise: Promise<boolean> | null = null;

/**
 * Attempt a silent token refresh via /api/auth/refresh.
 * Deduplicates concurrent callers so only one refresh request runs at a time.
 */
export async function refreshToken(): Promise<boolean> {
  if (_refreshPromise) return _refreshPromise;

  _refreshPromise = (async () => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      _refreshPromise = null;
    }
  })();

  return _refreshPromise;
}

/** Execute a fetch call with credentials and silently refresh + retry once on 401. */
export async function fetchWithAuthRefresh(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const res = await fetch(input, { ...init, credentials: "include" });
  if (res.status === 401) {
    const refreshed = await refreshToken();
    if (refreshed) {
      return fetch(input, { ...init, credentials: "include" });
    }
  }
  return res;
}
