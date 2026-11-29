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
 * POST /api/auth/refresh
 *
 * Proxies silent token refresh to the FastAPI backend and forwards
 * updated httpOnly Set-Cookie headers without echoing user PII.
 */
export async function POST(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);
    const clientIp =
      req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    if (clientIp) {
      headers["x-forwarded-for"] = clientIp;
    }

    const response = await fetch(`${backendUrl}/auth/refresh`, {
      method: "POST",
      headers,
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "Token refresh failed" },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const res = NextResponse.json(
      { status: "refreshed" },
      { headers: NO_STORE_HEADERS }
    );
    forwardSetCookies(response, res);
    return res;
  } catch (err) {
    console.error("[Server] Token refresh proxy error:", err);
    return internalErrorResponse();
  }
}
