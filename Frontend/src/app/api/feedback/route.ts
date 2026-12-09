import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieHeader, getBackendUrl, internalErrorResponse,
  misconfiguredResponse, NO_STORE_HEADERS, safeErrorMessage,
} from "@/lib/server-proxy";

export async function POST(req: NextRequest) {
  const backend = getBackendUrl();
  if (!backend) return misconfiguredResponse();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid feedback" }, { status: 400 });
  }
  const { query, response, suggestion } = body;
  try {
    const upstream = await fetch(backend + "/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: getAuthCookieHeader(req) },
      body: JSON.stringify({ query, response, suggestion }),
      signal: AbortSignal.timeout(30000),
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: safeErrorMessage(upstream.status, "Feedback could not be sent") },
        { status: upstream.status, headers: NO_STORE_HEADERS });
    }
    return NextResponse.json(await upstream.json(), { headers: NO_STORE_HEADERS });
  } catch {
    return internalErrorResponse();
  }
}
