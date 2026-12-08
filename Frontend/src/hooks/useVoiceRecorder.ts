"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { transcribeRecording } from "@/lib/api";
import { encodeRecording } from "@/lib/voice-recording";

export const MAX_RECORDING_SECONDS = 120; // 2 minutes
const SILENCE_TIMEOUT_MS = 5000; // Stop if no speech detected for 5 seconds
const SPEECH_RMS_THRESHOLD = 0.015;
const LEVEL_UPDATE_INTERVAL_MS = 60;
const NOTICE_DURATION_MS = 3500;

export interface UseVoiceRecorderReturn {
  isRecording: boolean;
  isTranscribing: boolean;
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

export function useVoiceRecorder(onTranscript: (text: string) => void): UseVoiceRecorderReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const captureRef = useRef<AudioWorkletNode | null>(null);
  const pendingRef = useRef<AbortController | null>(null);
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
    if (captureRef.current) {
      captureRef.current.port.onmessage = null;
      captureRef.current.port.close();
      captureRef.current.disconnect();
      captureRef.current = null;
    }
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
      if (!isRecordingRef.current) return;
      isRecordingRef.current = false;
      captureRef.current?.port.postMessage("finish");

      if (isMountedRef.current) {
        setIsRecording(false);
        setIsTranscribing(true);
        setAudioLevel(0);
        setRemainingSeconds(MAX_RECORDING_SECONDS);
        if (reason) {
          showNotice(reason);
        }
      }
    },
    [showNotice]
  );

  const startRecording = useCallback(async () => {
    if (captureRef.current || pendingRef.current || isStartingRef.current) return;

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
      streamRef.current = stream;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      await ctx.audioWorklet.addModule("/voice-capture.js");
      if (!isMountedRef.current || ctx !== audioCtxRef.current) return;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      const capture = new AudioWorkletNode(ctx, "voice-capture", {
        channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 0,
      });
      captureRef.current = capture;
      source.connect(capture);
      capture.onprocessorerror = () => {
        isRecordingRef.current = false;
        cleanupAudioPipeline();
        setIsRecording(false);
        setIsTranscribing(false);
        showNotice("Audio capture failed. Please record again.");
      };
      capture.port.onmessage = async (event: MessageEvent<Int16Array>) => {
        isRecordingRef.current = false;
        cleanupAudioPipeline();
        setIsRecording(false);
        setIsTranscribing(true);
        const controller = new AbortController();
        pendingRef.current = controller;
        try {
          if (!event.data.length || !event.data.some(sample => sample !== 0)) {
            throw new Error("No audio captured. Please try again.");
          }
          const text = await transcribeRecording(encodeRecording(event.data), controller.signal);
          if (!controller.signal.aborted) {
            clearNotice();
            onTranscript(text);
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            showNotice(err instanceof Error ? err.message : "Transcription failed.");
          }
        } finally {
          pendingRef.current = null;
          if (isMountedRef.current) setIsTranscribing(false);
        }
      };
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
  }, [cleanupAudioPipeline, clearNotice, onTranscript, showNotice, stopRecording]);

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
      pendingRef.current?.abort();
      isRecordingRef.current = false;
      cleanupAudioPipeline();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, [cleanupAudioPipeline]);

  return {
    isRecording,
    isTranscribing,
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
