import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  misconfiguredResponse,
  NO_STORE_HEADERS,
  safeErrorMessage,
} from "@/lib/server-proxy";

/**
 * PATCH /api/auth/preferences
 *
 * Proxies user preference updates (e.g., TTS voice selection) to the FastAPI backend.
 */
export async function PATCH(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const rawBody = await req.json().catch(() => null);
    const voice =
      rawBody && typeof rawBody === "object"
        ? (rawBody as Record<string, unknown>).voice
        : null;

    if (typeof voice !== "string" || !voice.trim() || voice.length > 50) {
      return NextResponse.json(
        { error: "Invalid voice selection" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const cookieHeader = getAuthCookieHeader(req);
    const response = await fetch(`${backendUrl}/auth/preferences`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: JSON.stringify({ voice: voice.trim() }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return NextResponse.json(
        {
          error: safeErrorMessage(
            response.status,
            "Failed to save preferences",
            data?.detail
          ),
        },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { status: String(data?.status ?? "success"), voice: String(data?.voice ?? voice.trim()) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[Server] Auth preferences proxy error:", err);
    return internalErrorResponse();
  }
}
