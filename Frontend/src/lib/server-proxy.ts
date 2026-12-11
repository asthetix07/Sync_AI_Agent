import { NextRequest, NextResponse } from "next/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_AUTH_COOKIES = ["access_token", "refresh_token"] as const;

export const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
};

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function getBackendUrl(): string | null {
  return process.env.BACKEND_BASE_URL || null;
}

export function misconfiguredResponse(): NextResponse {
  return NextResponse.json(
    { error: "Service temporarily unavailable" },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

export function internalErrorResponse(): NextResponse {
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

/**
 * Forward only the application auth cookies to the backend so unrelated
 * domain cookies are never leaked upstream.
 */
export function getAuthCookieHeader(req: NextRequest): string {
  const cookies: string[] = [];
  for (const name of ALLOWED_AUTH_COOKIES) {
    const cookie = req.cookies.get(name);
    if (cookie?.value) {
      cookies.push(`${name}=${cookie.value}`);
    }
  }
  return cookies.join("; ");
}

/** Forward all Set-Cookie headers from the backend response to the client. */
export function forwardSetCookies(
  upstream: Response,
  target: NextResponse
): void {
  const setCookieHeaders = upstream.headers.getSetCookie?.() ?? [];
  if (setCookieHeaders.length > 0) {
    for (const cookie of setCookieHeaders) {
      target.headers.append("set-cookie", cookie);
    }
  } else {
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) {
      target.headers.set("set-cookie", setCookie);
    }
  }
}

/**
 * Strip internal backend identifiers (e.g. `openid`) from user objects
 * before returning them to the browser.
 */
export function sanitizeUserProfile(
  user: Record<string, unknown> | null | undefined
): {
  name: string | null;
  email: string;
  profile_url: string | null;
  voice?: string;
} | null {
  if (!user || typeof user.email !== "string") return null;
  return {
    name: typeof user.name === "string" ? user.name : null,
    email: user.email,
    profile_url: typeof user.profile_url === "string" ? user.profile_url : null,
    voice: typeof user.voice === "string" ? user.voice : undefined,
  };
}

/**
 * Map upstream failures to safe client messages without exposing raw
 * backend tracebacks, upstream API errors, or internal environment details.
 */
export function safeErrorMessage(
  status: number,
  fallback: string,
  upstreamDetail?: unknown
): string {
  if (status === 401) return "Authentication required";
  if (status === 403) return "Access denied";
  if (status === 429) return "Rate limit exceeded";
  if (status >= 500) return fallback;
  if (
    typeof upstreamDetail === "string" &&
    upstreamDetail.trim().length > 0 &&
    upstreamDetail.length <= 200
  ) {
    return upstreamDetail;
  }
  return fallback;
}
