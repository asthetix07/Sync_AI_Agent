import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  misconfiguredResponse,
  NO_STORE_HEADERS,
  sanitizeUserProfile,
} from "@/lib/server-proxy";

/**
 * GET /api/auth/me
 *
 * Proxies the current-user check to the FastAPI backend.
 * Strips internal identifiers and never forwards raw backend error bodies.
 */
export async function GET(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);
    const clientIp =
      req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "";

    const headers: Record<string, string> = {};
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    if (clientIp) {
      headers["x-forwarded-for"] = clientIp;
    }

    const response = await fetch(`${backendUrl}/auth/me`, {
      method: "GET",
      headers,
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          error:
            response.status === 429
              ? "Rate limit exceeded"
              : "Not authenticated",
        },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const data = await response.json();
    const sanitized = sanitizeUserProfile(data);
    if (!sanitized) {
      return internalErrorResponse();
    }

    return NextResponse.json({
      ...sanitized,
      chat_model: data.chat_model,
      tts_voices: data.tts_voices,
    }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[Server] Auth /me proxy error:", err);
    return internalErrorResponse();
  }
}
