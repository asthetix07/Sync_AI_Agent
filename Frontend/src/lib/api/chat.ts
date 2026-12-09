import { z } from "zod";
import { fetchWithAuthRefresh } from "./client";

export interface ChatResponse {
  session_id: string;
  response: string;
  provider?: string;
  model?: string;
}

const FeedbackResponseSchema = z.object({
  status: z.literal("success"),
});

export type FeedbackResponse = z.infer<typeof FeedbackResponseSchema>;

/** Send a chat message and stream the response chunk-by-chunk. */
export async function sendMessage(
  sessionId: string,
  message: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal,
  provider?: string,
  model?: string,
  previousAnswer?: string
): Promise<void> {
  const res = await fetchWithAuthRefresh("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: sessionId,
      message,
      provider,
      model,
      ...(previousAnswer !== undefined ? { previous_answer: previousAnswer } : {}),
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Chat request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("Response body is not readable");
  }

  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk(decoder.decode(value, { stream: true }));
  }
}

/** Email the selected exchange and the user's improvement suggestion. */
export async function sendFeedback(
  query: string,
  response: string,
  suggestion: string,
  signal?: AbortSignal
): Promise<FeedbackResponse> {
  const res = await fetchWithAuthRefresh("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, response, suggestion }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Feedback failed (${res.status})`);
  }
  return FeedbackResponseSchema.parse(await res.json());
}
