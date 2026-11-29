import { NextRequest, NextResponse } from "next/server";
import {
  forwardSetCookies,
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  misconfiguredResponse,
  NO_STORE_HEADERS,
  sanitizeUserProfile,
} from "@/lib/server-proxy";

/**
 * POST /api/auth/google
 *
 * Proxies Google OAuth credential verification to the FastAPI backend.
 * Strips internal identifiers (e.g. `openid`) before responding to the browser.
 */
export async function POST(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { credential, token, state } = rawBody as Record<string, unknown>;
    if (
      (typeof credential !== "string" || !credential.trim()) &&
      (typeof token !== "string" || !token.trim())
    ) {
      return NextResponse.json(
        { error: "Authentication credential is required" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload: Record<string, string> = {};
    if (typeof credential === "string" && credential.trim()) {
      payload.credential = credential;
    } else if (typeof token === "string" && token.trim()) {
      payload.token = token;
    }
    if (typeof state === "string" && state.trim()) {
      payload.state = state;
    }

    const cookieHeader = getAuthCookieHeader(req);
    const response = await fetch(`${backendUrl}/auth/google`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error("[Server] Google auth backend error:", response.status);
      return NextResponse.json(
        { error: "Authentication failed" },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const data = await response.json();
    const sanitizedUser = sanitizeUserProfile(data?.user);
    if (!sanitizedUser) {
      return internalErrorResponse();
    }

    const res = NextResponse.json(
      { status: data.status, user: sanitizedUser },
      { headers: NO_STORE_HEADERS }
    );
    forwardSetCookies(response, res);
    return res;
  } catch (err) {
    console.error("[Server] Google auth proxy error:", err);
    return internalErrorResponse();
  }
}
