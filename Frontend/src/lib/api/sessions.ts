import { z } from "zod";
import { isValidSessionId } from "@/lib/url";
import { fetchWithAuthRefresh } from "./client";

const SessionSummarySchema = z.object({
  session_id: z.string(),
  message_count: z.number(),
});

const SessionHistoryMessageSchema = z.object({
  role: z.string(),
  content: z.string(),
});

const SessionHistoryResponseSchema = z.object({
  session_id: z.string(),
  messages: z.array(SessionHistoryMessageSchema),
});

const PdfPassageSchema = z.object({
  filename: z.string(),
  page: z.number().int().positive().nullable(),
  excerpt: z.string(),
});

export type SessionSummary = z.infer<typeof SessionSummarySchema>;
export type SessionHistoryMessage = z.infer<typeof SessionHistoryMessageSchema>;
export type SessionHistoryResponse = z.infer<typeof SessionHistoryResponseSchema>;
export type PdfPassage = z.infer<typeof PdfPassageSchema>;

/** List all sessions from the backend for sidebar hydration. */
export async function listSessions(signal?: AbortSignal): Promise<SessionSummary[]> {
  const res = await fetchWithAuthRefresh("/api/sessions", { signal });
  if (!res.ok) {
    throw new Error(`List sessions failed (${res.status})`);
  }
  return z.array(SessionSummarySchema).parse(await res.json());
}

/** Get the full chat history for a session from the backend. */
export async function getSessionHistory(
  sessionId: string,
  signal?: AbortSignal
): Promise<SessionHistoryResponse> {
  if (!isValidSessionId(sessionId)) {
    throw new Error("Invalid session ID");
  }
  const res = await fetchWithAuthRefresh(`/api/sessions/${sessionId}`, { signal });
  if (!res.ok) {
    throw new Error(`Session history failed (${res.status})`);
  }
  return SessionHistoryResponseSchema.parse(await res.json());
}

/** Delete a session and all its associated data (chat history + vectors). */
export async function deleteSession(
  sessionId: string,
  signal?: AbortSignal
): Promise<void> {
  if (!isValidSessionId(sessionId)) {
    throw new Error("Invalid session ID");
  }
  const res = await fetchWithAuthRefresh(`/api/sessions/${sessionId}`, {
    method: "DELETE",
    signal,
  });
  if (!res.ok) {
    throw new Error(`Delete failed (${res.status})`);
  }
}

/** Fetch the stored excerpt and metadata for a PDF citation inside a session. */
export async function getPdfPassage(
  sessionId: string,
  passageId: string,
  signal: AbortSignal
): Promise<PdfPassage> {
  const response = await fetchWithAuthRefresh(
    `/api/sessions/${sessionId}?citation=${encodeURIComponent(passageId)}`,
    { signal, cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error("Could not load this PDF passage.");
  }
  return PdfPassageSchema.parse(await response.json());
}
