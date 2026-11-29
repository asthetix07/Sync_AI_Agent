import { synthesizeSpeech } from "./api";

export interface AudioPlaybackHandle {
  stop: () => void;
}

export interface PlayAudioOptions {
  voice?: string;
  signal?: AbortSignal;
  onPlayStart?: () => void;
  onEnded?: () => void;
  onError?: (err: Error) => void;
}

/** Play WAV bytes via Web Audio API (no blob: URL required). */
async function playWithWebAudio(
  wavBlob: Blob,
  options?: PlayAudioOptions
): Promise<AudioPlaybackHandle> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const arrayBuffer = await wavBlob.arrayBuffer();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(ctx.destination);

  if (ctx.state === "suspended") {
    await ctx.resume();
  }

  let stopped = false;
  source.onended = () => {
    void ctx.close().catch(() => {});
    if (!stopped) {
      options?.onEnded?.();
    }
  };

  options?.onPlayStart?.();
  source.start(0);

  return {
    stop: () => {
      stopped = true;
      try {
        source.stop();
      } catch {
        // Ignore if already stopped
      }
      void ctx.close().catch(() => {});
    },
  };
}

/** Play WAV bytes via HTMLAudioElement using a blob: URL. */
async function playWithHtmlAudio(
  wavBlob: Blob,
  options?: PlayAudioOptions
): Promise<AudioPlaybackHandle> {
  const url = URL.createObjectURL(wavBlob);
  const audio = new Audio(url);

  let cleaned = false;
  let started = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    URL.revokeObjectURL(url);
  };

  audio.addEventListener("ended", () => {
    cleanup();
    options?.onEnded?.();
  });

  audio.addEventListener("error", () => {
    cleanup();
    if (started) {
      options?.onError?.(new Error("Failed to play generated audio."));
    }
  });

  try {
    await audio.play();
    started = true;
    options?.onPlayStart?.();
  } catch (err) {
    cleanup();
    throw err instanceof Error ? err : new Error("Failed to start audio playback.");
  }

  return {
    stop: () => {
      audio.pause();
      audio.currentTime = 0;
      cleanup();
    },
  };
}

/**
 * Synthesize speech via the backend TTS API and play the resulting WAV audio
 * in the browser, handling object URL lifecycle cleanup automatically.
 */
export async function playSynthesizedAudio(
  text: string,
  options?: PlayAudioOptions
): Promise<AudioPlaybackHandle> {
  const rawBlob = await synthesizeSpeech(text, options?.voice, options?.signal);

  if (options?.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const wavBlob =
    rawBlob.type === "audio/wav"
      ? rawBlob
      : new Blob([rawBlob], { type: "audio/wav" });

  try {
    return await playWithHtmlAudio(wavBlob, options);
  } catch (err) {
    // Fallback to Web Audio API if blob: media playback is blocked (e.g. stale CSP header)
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw err;
    }
    return playWithWebAudio(wavBlob, options);
  }
}
