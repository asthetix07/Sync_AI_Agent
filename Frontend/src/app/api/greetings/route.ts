import { NextResponse } from "next/server";
import { getBackendUrl, internalErrorResponse, misconfiguredResponse, NO_STORE_HEADERS } from "@/lib/server-proxy";

export async function GET() {
  const backend = getBackendUrl();
  if (!backend) return misconfiguredResponse();

  try {
    const upstream = await fetch(`${backend}/greetings`, {
      cache: "no-store",
      signal: AbortSignal.timeout(35_000),
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: "Greetings temporarily unavailable" }, {
        status: upstream.status, headers: NO_STORE_HEADERS,
      });
    }
    return NextResponse.json(await upstream.json(), { headers: NO_STORE_HEADERS });
  } catch {
    return internalErrorResponse();
  }
}
