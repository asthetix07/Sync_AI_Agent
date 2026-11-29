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
 * POST /api/tts
 *
 * Proxies text-to-speech synthesis requests to the FastAPI backend.
 * Sanitizes upstream errors so internal TTS API details are never leaked.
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

    const { text, voice } = rawBody as Record<string, unknown>;
    if (typeof text !== "string" || !text.trim() || text.length > 20000) {
      return NextResponse.json(
        { error: "Text must be between 1 and 20,000 characters" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload: { text: string; voice?: string } = { text };
    if (typeof voice === "string" && voice.trim()) {
      payload.voice = voice.trim();
    }

    const cookieHeader = getAuthCookieHeader(req);
    const response = await fetch(`${backendUrl}/tts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return NextResponse.json(
        {
          error: safeErrorMessage(
            response.status,
            "Voice synthesis failed",
            errorData?.detail
          ),
        },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", response.headers.get("content-type") || "audio/wav");
    headers.set("Cache-Control", "no-store");
    const voiceUsed = response.headers.get("x-voice-used");
    if (voiceUsed) {
      headers.set("X-Voice-Used", voiceUsed);
    }

    return new Response(response.body, {
      status: response.status,
      headers,
    });
  } catch (err) {
    console.error("[Server] TTS proxy error:", err);
    return internalErrorResponse();
  }
}
