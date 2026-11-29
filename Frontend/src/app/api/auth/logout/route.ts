import { NextRequest, NextResponse } from "next/server";
import {
  forwardSetCookies,
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  misconfiguredResponse,
  NO_STORE_HEADERS,
} from "@/lib/server-proxy";

/**
 * POST /api/auth/logout
 *
 * Proxies logout to the FastAPI backend and clears auth cookies.
 */
export async function POST(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);

    const response = await fetch(`${backendUrl}/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });

    if (!response.ok) {
      console.error("[Server] Logout backend error:", response.status);
      return NextResponse.json(
        { error: "Logout failed" },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const res = NextResponse.json(
      { status: "logged_out" },
      { headers: NO_STORE_HEADERS }
    );
    forwardSetCookies(response, res);
    return res;
  } catch (err) {
    console.error("[Server] Logout proxy error:", err);
    return internalErrorResponse();
  }
}
