import { NextRequest, NextResponse } from "next/server";

// Only the homepage has a Markdown equivalent. Keep other pages, chat
// noindex tags and 404 responses intact regardless of the Accept header.
export function proxy(request: NextRequest) {
  const accept = request.headers.get("accept") ?? "";
  const markdown = accept.includes("text/markdown") && !accept.includes("text/html");
  const response = markdown
    ? NextResponse.rewrite(new URL("/llms.txt", request.url))
    : NextResponse.next();
  response.headers.append("Vary", "Accept");
  return response;
}

export const config = { matcher: "/" };
