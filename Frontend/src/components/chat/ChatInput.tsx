"use client";

import { pdfUploadError } from "@/lib/pdf-upload";

import React, { useState, useRef, useEffect, useCallback, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  useVoiceRecorder,
  formatRemainingTime,
} from "@/hooks/useVoiceRecorder";
import MovingAudioWaves from "@/components/ui/MovingAudioWaves";

interface ChatInputProps {
  onSend: (message: string) => void;
  onUploadPdf?: (file: File) => void;
  isLoading?: boolean;
  isDisabled?: boolean;
  /** If true, center the input for the home screen layout */
  variant?: "home" | "chat";
}

const emptySubscribe = () => () => {};

export default function ChatInput({
  onSend,
  onUploadPdf,
  isLoading,
  isDisabled = false,
  variant = "chat",
}: ChatInputProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [input, setInput] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showFileNotice = useCallback((msg: string) => {
    setFileNotice(msg);
    if (fileNoticeTimerRef.current) clearTimeout(fileNoticeTimerRef.current);
    fileNoticeTimerRef.current = setTimeout(() => setFileNotice(null), 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (fileNoticeTimerRef.current) clearTimeout(fileNoticeTimerRef.current);
    };
  }, []);

  // Auto-focus input on pointer-fine devices when enabled
  useEffect(() => {
    if (!isDisabled && typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
      textareaRef.current?.focus();
    }
  }, [isDisabled]);
  const appendTranscript = useCallback((text: string) => {
    setInput(draft => draft && !/\s$/.test(draft) ? `${draft} ${text}` : draft + text);
    textareaRef.current?.focus();
  }, []);

  const {
    isRecording,
    isTranscribing,
    isRequestingPermission,
    remainingSeconds,
    audioLevel,
    statusNotice,
    stopRecording,
    toggleRecording,
  } = useVoiceRecorder(appendTranscript);

  const isMicDisabled = isDisabled || Boolean(isLoading) || isRequestingPermission || isTranscribing;
  const canSend = Boolean(input.trim()) && !isMicDisabled && !isRecording;

  // Stop active voice recording if input becomes disabled or chat starts loading
  useEffect(() => {
    if ((isDisabled || isLoading) && isRecording) {
      stopRecording();
    }
  }, [isDisabled, isLoading, isRecording, stopRecording]);

  // Allow Escape key to close/stop the centered recording modal
  useEffect(() => {
    if (!isRecording) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopRecording();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isRecording, stopRecording]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (canSend) {
      onSend(input.trim());
      setInput("");
      // Reset textarea height
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const validateAndUploadPdf = useCallback(
    (file: File | undefined) => {
      if (!file || !onUploadPdf || isDisabled || isLoading) return;
      const error = pdfUploadError(file);
      if (error) {
        showFileNotice(error);
        return;
      }
      setFileNotice(null);
      onUploadPdf(file);
    },
    [isDisabled, isLoading, onUploadPdf, showFileNotice]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    validateAndUploadPdf(file);
    e.target.value = ""; // reset so same file can be re-uploaded
  };

  // Auto-resize textarea — only grow when there's actual content
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    if (input.trim().length === 0) {
      textarea.style.height = "44px";
      textarea.style.overflowY = "hidden";
    } else {
      const nextHeight = Math.min(textarea.scrollHeight, 200);
      textarea.style.height = `${nextHeight}px`;
      textarea.style.overflowY = textarea.scrollHeight > 200 ? "auto" : "hidden";
    }
  }, [input]);

  const recordingModal = isClient
    ? createPortal(
          <AnimatePresence>
            {isRecording && (
              <motion.div
                key="voice-recording-backdrop"
                initial={{ opacity: 0, backdropFilter: "blur(0px)" }}
                animate={{ opacity: 1, backdropFilter: "blur(24px)" }}
                exit={{ opacity: 0, backdropFilter: "blur(0px)" }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => stopRecording()}
                className="fixed inset-0 z-[100]"
                style={{
                  background: "var(--color-overlay)",
                  willChange: "opacity, backdrop-filter",
                }}
                aria-hidden="true"
              />
            )}
            {isRecording && (
              <motion.div
                key="voice-recording-modal"
                initial={{ opacity: 0, scale: 0.94, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="fixed inset-0 z-[101] flex items-center justify-center p-4 pointer-events-none"
                role="dialog"
                aria-modal="true"
                aria-label="Voice recording"
              >
                {/* Centered Horizontal Modal (styled like the glass chat drawer) */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto relative max-w-[92vw] rounded-full px-5 sm:px-7 py-3.5 flex items-center justify-between gap-4 sm:gap-5 overflow-hidden glass-drawer"
                  style={{
                    border: "1px solid var(--glass-border-vibrant)",
                    boxShadow: "var(--glass-highlight), var(--glass-shadow)",
                  }}
                >
                  {/* Subtle accent glow orbs matching the chat panel */}
                  <div
                    className="pointer-events-none absolute -top-10 -right-8 w-32 h-32 rounded-full blur-3xl opacity-35"
                    style={{
                      background:
                        "radial-gradient(circle, rgba(99, 102, 241, 0.55), rgba(6, 182, 212, 0.25), transparent 70%)",
                    }}
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute -bottom-10 -left-8 w-32 h-32 rounded-full blur-3xl opacity-30"
                    style={{
                      background:
                        "radial-gradient(circle, rgba(168, 85, 247, 0.5), transparent 70%)",
                    }}
                    aria-hidden="true"
                  />

                  <div className="relative z-10 flex items-center gap-3">
                    <MovingAudioWaves size="md" audioLevel={audioLevel} />
                    <span
                      className="text-xs sm:text-sm font-medium tracking-wide whitespace-nowrap"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      Listening...
                    </span>
                  </div>

                  <div className="relative z-10 flex items-center gap-2.5 sm:gap-3">
                    <span
                      className="font-mono text-xs sm:text-sm font-semibold tabular-nums px-3 py-1 rounded-full glass-pill"
                      style={{
                        color:
                          remainingSeconds <= 15
                            ? "var(--color-red-text-hover)"
                            : "var(--color-text-primary)",
                      }}
                      title="Remaining recording time"
                      aria-live="polite"
                    >
                      {formatRemainingTime(remainingSeconds)}
                    </span>

                    <button
                      type="button"
                      onClick={() => stopRecording()}
                      className="px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer glass-pill hover:opacity-100 opacity-90 whitespace-nowrap"
                      style={{
                        borderColor: "var(--glass-border-vibrant)",
                        color: "var(--color-text-primary)",
                      }}
                    >
                      Stop
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div className={`w-full ${variant === "home" ? "max-w-2xl" : "max-w-4xl"} mx-auto px-3 sm:px-4`}>
      {recordingModal}

      {/* ── Voice / File Status Notice ───────────────────────── */}
      <AnimatePresence>
        {!isRecording && (fileNotice || statusNotice || isTranscribing) && (
          <motion.div
            key="input-status-notice"
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="flex justify-center mb-2.5"
          >
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full glass-pill text-xs font-medium ${
                fileNotice ? "!border-rose-500/45" : ""
              }`}
              style={{
                borderColor: fileNotice ? undefined : "var(--glass-border)",
                color: fileNotice ? "var(--color-red-text-hover)" : "var(--color-text-secondary)",
              }}
              role="status"
            >
              <span>{fileNotice ? fileNotice : isTranscribing ? "Transcribing…" : statusNotice}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <form
        onSubmit={handleSubmit}
        className="relative flex items-end gap-2 p-2.5 sm:p-3 rounded-2xl transition-all duration-300 ease-out backdrop-blur-2xl saturate-150"
        style={{
          background: "var(--glass-bg)",
          border: isFocused || isRecording
            ? "1px solid var(--glass-border-vibrant)"
            : "1px solid var(--glass-border)",
          boxShadow: isFocused || isRecording
            ? "var(--glass-highlight), 0 0 0 1px var(--glass-border-vibrant), 0 24px 52px -12px rgba(99, 102, 241, 0.24)"
            : "var(--glass-highlight), var(--glass-shadow)",
        }}
      >
        {/* Attachment Button */}
        {onUploadPdf && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              onChange={handleFileChange}
              className="hidden"
              id="pdf-upload-input"
            />
            <button
              type="button"
              disabled={isDisabled || Boolean(isLoading)}
              onClick={() => fileInputRef.current?.click()}
              className="p-2 sm:p-2.5 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 opacity-75 hover:opacity-100"
              style={{ color: "var(--color-text-muted)" }}
              title="Upload PDF"
            >
              <img
                src="/Open%20folder.svg"
                alt="Add file"
                className="w-[18px] h-[18px] sm:w-[20px] sm:h-[20px] transition-transform duration-200 hover:scale-105"
                style={{ filter: "var(--color-file-icon-filter)" }}
              />
            </button>
          </>
        )}

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onKeyDown={handleKeyDown}
          placeholder={isDisabled ? "Please log in to use Sync AI..." : "Ask Sync AI anything..."}
          disabled={isDisabled}
          className="flex-1 bg-transparent border-none focus:ring-0 resize-none py-2 sm:py-2.5 px-2 text-sm sm:text-[15px] leading-relaxed disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            color: "var(--color-text-primary)",
            caretColor: "var(--color-accent)",
            minHeight: "44px",
            maxHeight: "200px",
            overflowY: "hidden",
          }}
        />

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 pr-1 shrink-0 pb-0.5">
          {/* Microphone Button (just before Send) */}
          <motion.button
            whileHover={{ scale: !isMicDisabled ? 1.06 : 1 }}
            whileTap={{ scale: !isMicDisabled ? 0.92 : 1 }}
            transition={{ type: "spring", stiffness: 450, damping: 25 }}
            type="button"
            onClick={toggleRecording}
            disabled={isMicDisabled}
            aria-label={isRecording ? "Stop voice recording" : "Record voice"}
            aria-pressed={isRecording}
            title={
              isRequestingPermission
                ? "Requesting microphone permission..."
                : isRecording
                  ? `Stop recording (${formatRemainingTime(remainingSeconds)} remaining)`
                  : "Record voice"
            }
            className={`relative p-2 sm:p-2.5 rounded-xl transition-all duration-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ${
              isRecording
                ? "opacity-100"
                : "opacity-75 hover:opacity-100"
            }`}
          >
            <img
              src="/Microphone.svg"
              alt={isRecording ? "Recording voice" : "Voice input"}
              className="relative z-10 w-[18px] h-[18px] sm:w-[20px] sm:h-[20px]"
            />
          </motion.button>

          {/* Send Button */}
          <motion.button
            whileHover={{ scale: input.trim() && !isLoading && !isDisabled ? 1.06 : 1 }}
            whileTap={{ scale: input.trim() && !isLoading && !isDisabled ? 0.92 : 1 }}
            transition={{ type: "spring", stiffness: 450, damping: 25 }}
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message"
            className="p-2 sm:p-2.5 transition-all duration-200 opacity-80 hover:opacity-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <img
              src="/Send.svg"
              alt="Send"
              className="w-[18px] h-[18px] sm:w-[20px] sm:h-[20px]"
            />
          </motion.button>
        </div>
      </form>
    </div>
  );
}
