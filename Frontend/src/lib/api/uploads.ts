import { z } from "zod";
import { fetchWithAuthRefresh } from "./client";

const UploadResponseSchema = z.object({
  session_id: z.string(),
  filename: z.string(),
  chunks_stored: z.number(),
});

export type UploadResponse = z.infer<typeof UploadResponseSchema>;

/** Upload a PDF file to be ingested into the session's RAG pipeline. */
export async function uploadPdf(
  sessionId: string,
  file: File,
  signal?: AbortSignal
): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("session_id", sessionId);
  formData.append("file", file);

  const res = await fetchWithAuthRefresh("/api/upload-pdf", {
    method: "POST",
    body: formData,
    signal,
  });
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status})`);
  }
  return UploadResponseSchema.parse(await res.json());
}
