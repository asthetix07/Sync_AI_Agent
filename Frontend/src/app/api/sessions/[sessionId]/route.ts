import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  isValidUuid,
  misconfiguredResponse,
  NO_STORE_HEADERS,
  safeErrorMessage,
} from "@/lib/server-proxy";

/**
 * GET    /api/sessions/:sessionId -> Retrieve full chat history
 * DELETE /api/sessions/:sessionId -> Delete a session
 *
 * Validates `sessionId` as a UUID to prevent path traversal / SSRF against
 * the internal backend URL.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const backendUrl = getBackendUrl();
  const { sessionId } = await params;

  if (!backendUrl) {
    return misconfiguredResponse();
  }

  if (!isValidUuid(sessionId)) {
    return NextResponse.json(
      { error: "Invalid session ID" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);
    const citation = req.nextUrl.searchParams.get("citation");
    if (citation !== null && !isValidUuid(citation)) {
      return NextResponse.json({ error: "Invalid citation ID" }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const path = citation ? `/sessions/${sessionId}/citations/${citation}` : `/sessions/${sessionId}`;

    const response = await fetch(`${backendUrl}${path}`, {
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });

    if (!response.ok) {
      console.error("[Server] Session GET backend error:", response.status);
      return NextResponse.json(
        { error: safeErrorMessage(response.status, "Request failed") },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const data = await response.json();
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[Server] Session GET proxy error:", err);
    return internalErrorResponse();
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const backendUrl = getBackendUrl();
  const { sessionId } = await params;

  if (!backendUrl) {
    return misconfiguredResponse();
  }

  if (!isValidUuid(sessionId)) {
    return NextResponse.json(
      { error: "Invalid session ID" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const cookieHeader = getAuthCookieHeader(req);

    const response = await fetch(`${backendUrl}/sessions/${sessionId}`, {
      method: "DELETE",
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
    });

    if (!response.ok) {
      console.error("[Server] Session DELETE backend error:", response.status);
      return NextResponse.json(
        { error: safeErrorMessage(response.status, "Delete failed") },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[Server] Session DELETE proxy error:", err);
    return internalErrorResponse();
  }
}
