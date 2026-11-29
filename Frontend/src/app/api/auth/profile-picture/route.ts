import { NextRequest, NextResponse } from "next/server";
import {
  forwardSetCookies,
  getAuthCookieHeader,
  getBackendUrl,
  internalErrorResponse,
  misconfiguredResponse,
  NO_STORE_HEADERS,
  safeErrorMessage,
} from "@/lib/server-proxy";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/**
 * POST /api/auth/profile-picture
 *
 * Proxies profile picture upload to FastAPI backend without leaking
 * internal environment variable names or upstream SDK exceptions.
 */
export async function POST(req: NextRequest) {
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    return misconfiguredResponse();
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Image file is required" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Invalid image format. Allowed formats: JPG, PNG, WEBP, GIF" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json(
        { error: "Image file size must be between 1 byte and 5MB" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const cookieHeader = getAuthCookieHeader(req);
    const upstreamForm = new FormData();
    upstreamForm.append("file", file);

    const response = await fetch(`${backendUrl}/auth/profile-picture`, {
      method: "POST",
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
      body: upstreamForm,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return NextResponse.json(
        {
          error: safeErrorMessage(
            response.status,
            "Failed to update profile picture",
            data?.detail
          ),
        },
        { status: response.status, headers: NO_STORE_HEADERS }
      );
    }

    const nextResponse = NextResponse.json(
      {
        status: String(data?.status ?? "success"),
        profile_url: String(data?.profile_url ?? ""),
      },
      { headers: NO_STORE_HEADERS }
    );
    forwardSetCookies(response, nextResponse);
    return nextResponse;
  } catch (err: unknown) {
    console.error("[Server] Profile picture proxy error:", err);
    return internalErrorResponse();
  }
}
