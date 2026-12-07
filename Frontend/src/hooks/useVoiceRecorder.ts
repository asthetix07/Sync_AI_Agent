"use client";

import { useState, useRef, useCallback, useEffect } from "react";

export const MAX_RECORDING_SECONDS = 120; // 2 minutes
const SILENCE_TIMEOUT_MS = 5000; // Stop if no speech detected for 5 seconds
const SPEECH_RMS_THRESHOLD = 0.015;
const LEVEL_UPDATE_INTERVAL_MS = 60;
const NOTICE_DURATION_MS = 3500;

export interface UseVoiceRecorderReturn {
  isRecording: boolean;
  isRequestingPermission: boolean;
  remainingSeconds: number;
  audioLevel: number;
  statusNotice: string | null;
  startRecording: () => Promise<void>;
  stopRecording: (reason?: string) => void;
  toggleRecording: () => void;
  clearNotice: () => void;
}

/** Format seconds as M:SS (e.g. 2:00, 0:45). */
export function formatRemainingTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getPermissionErrorMessage(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Microphone permission denied. Please allow access in your browser.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No microphone detected on this device.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Microphone is currently in use by another application.";
    }
  }
  return "Unable to access microphone. Please check your browser settings.";
}

/**
 * Manages browser microphone permission, live audio-level sampling for animation,
 * automatic stop after 3s of silence, and a 2-minute countdown timer.
 * Currently animation-only (no backend upload/transcription yet).
 */
export function useVoiceRecorder(): UseVoiceRecorderReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(MAX_RECORDING_SECONDS);
  const [audioLevel, setAudioLevel] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const isStartingRef = useRef(false);
  const isRecordingRef = useRef(false);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const backupIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startedAtRef = useRef<number>(0);
  const lastSpeechAtRef = useRef<number>(0);
  const lastLevelUpdateRef = useRef<number>(0);

  const showNotice = useCallback((message: string) => {
    if (!isMountedRef.current) return;
    setStatusNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setStatusNotice(null);
      }
    }, NOTICE_DURATION_MS);
  }, []);

  const clearNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setStatusNotice(null);
  }, []);

  const cleanupAudioPipeline = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (backupIntervalRef.current !== null) {
      clearInterval(backupIntervalRef.current);
      backupIntervalRef.current = null;
    }
    try {
      sourceRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    sourceRef.current = null;
    try {
      analyserRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    analyserRef.current = null;

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(
    (reason?: string) => {
      if (!isRecordingRef.current && !streamRef.current) return;
      isRecordingRef.current = false;
      cleanupAudioPipeline();

      if (isMountedRef.current) {
        setIsRecording(false);
        setAudioLevel(0);
        setRemainingSeconds(MAX_RECORDING_SECONDS);
        if (reason) {
          showNotice(reason);
        }
      }
    },
    [cleanupAudioPipeline, showNotice]
  );

  const startRecording = useCallback(async () => {
    if (isRecordingRef.current || isStartingRef.current) return;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      showNotice("Voice recording is not supported in this browser.");
      return;
    }

    clearNotice();
    isStartingRef.current = true;
    setIsRequestingPermission(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      sourceRef.current = source;
      analyserRef.current = analyser;

      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          stopRecording("Microphone disconnected.");
        };
      });

      const now = Date.now();
      startedAtRef.current = now;
      lastSpeechAtRef.current = now;
      lastLevelUpdateRef.current = 0;
      isRecordingRef.current = true;

      setRemainingSeconds(MAX_RECORDING_SECONDS);
      setIsRecording(true);

      const samples = new Float32Array(analyser.fftSize);

      const checkTimersAndLevel = () => {
        if (!isRecordingRef.current || !analyserRef.current) return;

        const currentTime = Date.now();
        analyserRef.current.getFloatTimeDomainData(samples);

        let sumSquares = 0;
        for (let i = 0; i < samples.length; i++) {
          const val = samples[i];
          sumSquares += val * val;
        }
        const rms = Math.sqrt(sumSquares / samples.length);

        if (rms >= SPEECH_RMS_THRESHOLD) {
          lastSpeechAtRef.current = currentTime;
        }

        // Stop if no speech detected for 5 seconds
        if (currentTime - lastSpeechAtRef.current >= SILENCE_TIMEOUT_MS) {
          stopRecording("Recording stopped — no speech detected for 5s.");
          return;
        }

        // Stop at 2-minute max recording length
        const elapsedMs = currentTime - startedAtRef.current;
        const maxMs = MAX_RECORDING_SECONDS * 1000;
        if (elapsedMs >= maxMs) {
          stopRecording("Recording stopped — 2:00 max length reached.");
          return;
        }

        const nextRemaining = Math.max(
          0,
          Math.ceil((maxMs - elapsedMs) / 1000)
        );
        setRemainingSeconds((prev) =>
          prev !== nextRemaining ? nextRemaining : prev
        );

        if (currentTime - lastLevelUpdateRef.current >= LEVEL_UPDATE_INTERVAL_MS) {
          lastLevelUpdateRef.current = currentTime;
          const normalized = Math.min(1, Math.max(0, rms * 10));
          setAudioLevel(normalized);
        }
      };

      const loop = () => {
        if (!isRecordingRef.current) return;
        checkTimersAndLevel();
        if (isRecordingRef.current) {
          rafRef.current = requestAnimationFrame(loop);
        }
      };

      rafRef.current = requestAnimationFrame(loop);
      backupIntervalRef.current = setInterval(checkTimersAndLevel, 250);
    } catch (err: unknown) {
      cleanupAudioPipeline();
      showNotice(getPermissionErrorMessage(err));
    } finally {
      isStartingRef.current = false;
      if (isMountedRef.current) {
        setIsRequestingPermission(false);
      }
    }
  }, [cleanupAudioPipeline, clearNotice, showNotice, stopRecording]);

  const toggleRecording = useCallback(() => {
    if (isRecordingRef.current) {
      stopRecording();
    } else {
      void startRecording();
    }
  }, [startRecording, stopRecording]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isRecordingRef.current = false;
      cleanupAudioPipeline();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, [cleanupAudioPipeline]);

  return {
    isRecording,
    isRequestingPermission,
    remainingSeconds,
    audioLevel,
    statusNotice,
    startRecording,
    stopRecording,
    toggleRecording,
    clearNotice,
  };
}
