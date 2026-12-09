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

import { MAX_PDF_BYTES, pdfUploadError } from "@/lib/pdf-upload";

/**
 * POST /api/upload-pdf
 *
 * Proxies PDF uploads to the FastAPI backend with input validation
 * and sanitized error responses.
 */
export async function POST(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const formData = await req.formData();
    const sessionId = formData.get("session_id");
    const file = formData.get("file");

    if (!isValidUuid(sessionId)) {
      return NextResponse.json(
        { error: "Invalid session ID" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Only PDF files are accepted" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const error = pdfUploadError(file);
    if (error) {
      return NextResponse.json(
        { error },
        { status: file.size > MAX_PDF_BYTES ? 413 : 400, headers: NO_STORE_HEADERS }
      );
    }

    const cookieHeader = getAuthCookieHeader(req);
    const upstreamForm = new FormData();
    upstreamForm.append("session_id", sessionId.trim());
    upstreamForm.append("file", file);

    const response = await fetch(`${backendUrl}/upload-pdf`, {
      method: "POST",
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
      body: upstreamForm,
    });

    if (!response.ok) {
      console.error("[Server] Upload backend error:", response.status);
      return NextResponse.json(
        { error: safeErrorMessage(response.status, "Upload failed") },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const data = await response.json();
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[Server] Upload proxy error:", err);
    return internalErrorResponse();
  }
}
