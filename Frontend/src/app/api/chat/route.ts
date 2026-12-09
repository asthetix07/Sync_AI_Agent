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
 * POST /api/chat
 *
 * Proxies chat messages to the FastAPI backend without exposing
 * raw backend error details or internal configuration.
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

    const { session_id, message, provider, model, previous_answer } = rawBody as Record<
      string,
      unknown
    >;

    if (!isValidUuid(session_id)) {
      return NextResponse.json(
        { error: "Invalid session ID" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        { error: "Message cannot be empty" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload: Record<string, string> = {
      session_id: session_id.trim(),
      message,
    };
    if (previous_answer !== undefined) {
      if (typeof previous_answer !== "string" || !previous_answer.length) {
        return NextResponse.json({ error: "Invalid previous answer" }, { status: 400 });
      }
      payload.previous_answer = previous_answer;
    }
    if (typeof provider === "string" && provider.trim()) {
      payload.provider = provider.trim();
    }
    if (typeof model === "string" && model.trim()) {
      payload.model = model.trim();
    }

    const cookieHeader = getAuthCookieHeader(req);
    const response = await fetch(`${backendUrl}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: JSON.stringify(payload),
      signal: req.signal,
    });

    if (!response.ok) {
      console.error("[Server] Chat backend error:", response.status);
      return NextResponse.json(
        { error: safeErrorMessage(response.status, "Request failed") },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", "text/event-stream");
    headers.set("Cache-Control", "no-store, no-cache, no-transform");
    headers.set("Connection", "keep-alive");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err) {
    console.error("[Server] Chat proxy error:", err);
    return internalErrorResponse();
  }
}
