import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieHeader, getBackendUrl, internalErrorResponse, misconfiguredResponse,
  NO_STORE_HEADERS, safeErrorMessage,
} from "@/lib/server-proxy";

export async function POST(req: NextRequest) {
  const backend = getBackendUrl();
  if (!backend) return misconfiguredResponse();
  try {
    const options: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: {
        Cookie: getAuthCookieHeader(req),
        "Content-Type": req.headers.get("content-type") || "application/octet-stream",
      },
      body: req.body,
      duplex: "half",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(105_000)]),
    };
    const response = await fetch(`${backend}/transcriptions`, options);
    const data = await response.json();
    if (!response.ok) {
      const fallback = response.status === 503
        ? "Voice transcription is currently unavailable."
        : "Could not transcribe this recording. Please try again.";
      return NextResponse.json(
        { error: safeErrorMessage(response.status, fallback, data.detail) },
        { status: response.status, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json({ text: data.text }, { headers: NO_STORE_HEADERS });
  } catch {
    return internalErrorResponse();
  }
}
