import { z } from "zod";
import { fetchWithAuthRefresh } from "./client";

/** Transcribe recorded WAV audio into text via /api/transcriptions. */
export async function transcribeRecording(
  audio: Blob,
  signal: AbortSignal
): Promise<string> {
  const response = await fetchWithAuthRefresh("/api/transcriptions", {
    method: "POST",
    body: audio,
    signal,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Transcription failed.");
  }
  return z.string().trim().min(1).parse(data.text);
}

/** Synthesize speech audio (WAV Blob) for text using the user's saved or preview voice. */
export async function synthesizeSpeech(
  text: string,
  voice?: string,
  signal?: AbortSignal
): Promise<Blob> {
  const body: { text: string; voice?: string } = { text };
  if (voice) body.voice = voice;

  const res = await fetchWithAuthRefresh("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Voice generation failed (${res.status})`);
  }

  return res.blob();
}
