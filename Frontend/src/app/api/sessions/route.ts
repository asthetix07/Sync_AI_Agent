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
 * GET /api/sessions
 *
 * Proxies session listing to the FastAPI backend.
 */
export async function GET(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);

    const response = await fetch(`${backendUrl}/sessions`, {
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });

    if (!response.ok) {
      console.error("[Server] Sessions list backend error:", response.status);
      return NextResponse.json(
        { error: safeErrorMessage(response.status, "Request failed") },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const data = await response.json();
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[Server] Sessions list proxy error:", err);
    return internalErrorResponse();
  }
}
