"use client";

import { pdfUploadError } from "@/lib/pdf-upload";

import React, { useRef, useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus, vs } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  User,
  Bot,
  Check,
  RotateCcw,
  Terminal,
  StopCircle,
  ArrowDown,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import type { Message } from "@/types";
import { sendFeedback } from "@/lib/api";
import ChatInput from "./ChatInput";
import MovingAudioWaves from "@/components/ui/MovingAudioWaves";
import PdfCitationDialog from "@/components/modals/PdfCitationDialog";
import { useTheme } from "@/components/providers/ThemeProvider";
import { playSynthesizedAudio, type AudioPlaybackHandle } from "@/lib/audio";
import { isSafeImageUrl, isSafeLinkHref, isValidSessionId } from "@/lib/url";

const JETBRAINS_MONO_FAMILY =
  'var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function withJetBrainsMono(
  baseStyle: Record<string, React.CSSProperties>
): Record<string, React.CSSProperties> {
  return {
    ...baseStyle,
    'pre[class*="language-"]': {
      ...baseStyle['pre[class*="language-"]'],
      fontFamily: JETBRAINS_MONO_FAMILY,
    },
    'code[class*="language-"]': {
      ...baseStyle['code[class*="language-"]'],
      fontFamily: JETBRAINS_MONO_FAMILY,
    },
  };
}

const darkCodeTheme = withJetBrainsMono(vscDarkPlus);
const lightCodeTheme = withJetBrainsMono(vs);

interface ChatViewProps {
  sessionId: string;
  sessionTitle?: string;
  messages: Message[];
  isLoading: boolean;
  loadingKind?: "chat" | "upload" | null;
  isHydrating?: boolean;
  sessionNotFound?: boolean;
  onNewChat?: () => void;
  onSend: (message: string) => void;
  onStop?: () => void;
  onRegenerate?: () => Promise<void>;
  onUploadPdf?: (file: File) => void;
  isLoggedIn: boolean;
  userProfile?: {
    name: string | null;
    email: string;
    profile_url?: string | null;
  } | null;
}

/* ── User Avatar with fallback ──────────────────────────── */
function UserAvatar({ profileUrl, name }: { profileUrl?: string | null; name?: string | null }) {
  const [error, setError] = useState(false);

  useEffect(() => {
    setError(false);
  }, [profileUrl]);

  if (isSafeImageUrl(profileUrl) && !error) {
    return (
      <img
        src={profileUrl}
        alt={name || "User"}
        className="w-full h-full object-cover"
        referrerPolicy="no-referrer"
        onError={() => setError(true)}
      />
    );
  }

  return <User size={16} className="text-white" />;
}

/* ── Tiny copy-to-clipboard helper ──────────────────────── */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clean up timeout on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard write errors in restricted contexts
    }
  }, [text]);

  return (
    <motion.button
      type="button"
      whileHover={{ scale: 1.15 }}
      whileTap={{ scale: 0.88 }}
      onClick={handleCopy}
      title={copied ? "Copied!" : "Copy"}
      aria-label="Copy"
      className={`p-1 transition-all cursor-pointer ${
        copied
          ? "opacity-100"
          : "opacity-35 grayscale brightness-75 hover:opacity-100 hover:grayscale-0 hover:brightness-100"
      }`}
    >
      {copied ? (
        <Check size={14} className="text-emerald-400" />
      ) : (
        <img src="/Copy.svg" alt="Copy" className="w-[15px] h-[15px]" />
      )}
    </motion.button>
  );
}

const MAX_FEEDBACK_CHARS = 100;

function readableAnswer(content: string) {
  return content.replace(/(?:\r?\n)+(?:\[S\d+\]: #pdf-source-[a-f\d-]{36}|\[W\d+\]: <https?:\/\/[^\s<>]+>)(?=\r?\n|$)/gi, "").trimEnd();
}

export default function ChatView({
  sessionId,
  sessionTitle,
  messages,
  isLoading,
  loadingKind = null,
  isHydrating = false,
  sessionNotFound = false,
  onNewChat,
  onSend,
  onStop,
  onRegenerate,
  onUploadPdf,
  isLoggedIn,
  userProfile,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  const [passageId, setPassageId] = useState<string | null>(null);

  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [feedbackTarget, setFeedbackTarget] = useState<Message | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const improvementModalOpen = Boolean(feedbackTarget);
  const [improvementText, setImprovementText] = useState("");
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAtBottomRef = useRef(true);
  const hasInitialScrolledRef = useRef(false);

  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioAbortRef = useRef<AbortController | null>(null);
  const audioHandleRef = useRef<AudioPlaybackHandle | null>(null);

  const stopCurrentAudio = useCallback(() => {
    audioAbortRef.current?.abort();
    audioAbortRef.current = null;
    audioHandleRef.current?.stop();
    audioHandleRef.current = null;
    setLoadingAudioId(null);
    setPlayingAudioId(null);
  }, []);

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      stopCurrentAudio();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [stopCurrentAudio]);

  // Close feedback modal on Escape
  useEffect(() => {
    if (!improvementModalOpen || submittingFeedback) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFeedbackTarget(null);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [improvementModalOpen, submittingFeedback]);

  // Monitor scroll distance from bottom
  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const distance = scrollHeight - scrollTop - clientHeight;
    const isNear = distance < 120;
    isAtBottomRef.current = isNear;
    setShowScrollBottom(distance > 160);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
      isAtBottomRef.current = true;
      setShowScrollBottom(false);
    }
  }, []);

  // Instant jump on initial session load, jitter-free auto-scroll during streaming,
  // and smooth scroll on message completion or user prompt
  useEffect(() => {
    if (!scrollRef.current || messages.length === 0) return;
    if (!hasInitialScrolledRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      hasInitialScrolledRef.current = true;
      isAtBottomRef.current = true;
      return;
    }
    if (isAtBottomRef.current) {
      if (isLoading) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      } else {
        scrollRef.current.scrollTo({
          top: scrollRef.current.scrollHeight,
          behavior: "smooth",
        });
      }
    }
  }, [messages, isLoading]);

  const handleImprovementTextChange = useCallback((value: string) => {
    setImprovementText(value.slice(0, MAX_FEEDBACK_CHARS));
  }, []);

  const handleImprovementSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const suggestion = improvementText.trim();
      if (!feedbackTarget?.query || !suggestion || submittingFeedback) return;
      setSubmittingFeedback(true);
      try {
        await sendFeedback(feedbackTarget.query, feedbackTarget.content, suggestion);
        setFeedbackTarget(null);
        setImprovementText("");
        showToast("success", "Feedback sent. Thank you!");
      } catch {
        showToast("error", "Feedback could not be sent. Please try again.");
      } finally {
        setSubmittingFeedback(false);
      }
    },
    [feedbackTarget, improvementText, submittingFeedback, showToast]
  );

  const handlePlayAudio = useCallback(
    async (messageId: string, content: string) => {
      if (!isLoggedIn) {
        showToast("error", "Please log in to play audio.");
        return;
      }

      const wasActive = loadingAudioId === messageId || playingAudioId === messageId;
      stopCurrentAudio();
      if (wasActive) return;

      if (!content.trim()) {
        showToast("error", "No text available to play.");
        return;
      }

      const controller = new AbortController();
      audioAbortRef.current = controller;
      setLoadingAudioId(messageId);

      try {
        const handle = await playSynthesizedAudio(content, {
          signal: controller.signal,
          onPlayStart: () => {
            setLoadingAudioId(null);
            setPlayingAudioId(messageId);
          },
          onEnded: () => {
            setPlayingAudioId((prev) => (prev === messageId ? null : prev));
            audioHandleRef.current = null;
          },
          onError: (err) => {
            setPlayingAudioId((prev) => (prev === messageId ? null : prev));
            audioHandleRef.current = null;
            showToast("error", err.message);
          },
        });
        audioHandleRef.current = handle;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        setLoadingAudioId((prev) => (prev === messageId ? null : prev));
        setPlayingAudioId((prev) => (prev === messageId ? null : prev));
        const msg = err instanceof Error ? err.message : "Failed to generate audio.";
        showToast("error", msg);
      }
    },
    [isLoggedIn, loadingAudioId, playingAudioId, showToast, stopCurrentAudio]
  );

  const canRegenerate = Boolean(messages.at(-1)?.query);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onUploadPdf || !isLoggedIn || isLoading) return;
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      setIsDraggingPdf(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDraggingPdf(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsDraggingPdf(false);
    if (!onUploadPdf || !isLoggedIn || isLoading) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    const error = pdfUploadError(file);
    if (error) {
      showToast("error", error);
      return;
    }
    onUploadPdf(file);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col h-dvh overflow-hidden relative"
    >
      {/* ── Drag-and-Drop Overlay ───────────────────────────── */}
      <AnimatePresence>
        {isDraggingPdf && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-3 z-40 rounded-3xl border-2 border-dashed flex items-center justify-center backdrop-blur-md"
            style={{
              borderColor: "var(--color-accent-drop-border)",
              background: "var(--color-accent-drop)",
            }}
          >
            <div className="px-6 py-4 rounded-2xl glass-panel text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
              Drop PDF to attach to this chat
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Header ──────────────────────────────────────────── */}
      {passageId && (
        <PdfCitationDialog key={passageId} sessionId={sessionId} passageId={passageId}
          onClose={() => setPassageId(null)} />
      )}
      <div
        className="h-14 flex items-center justify-between px-6 backdrop-blur-xl z-20 shrink-0"
        style={{
          background: "linear-gradient(to bottom, var(--glass-bg) 55%, transparent 100%)",
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0 pr-10 md:pr-0">
          <div
            className="w-2 h-2 rounded-full animate-pulse shrink-0"
            style={{ background: "var(--color-status-active)" }}
          />
          <span
            className="font-sync-ai text-[13px] font-medium tracking-wide shrink-0"
            style={{ color: "var(--color-text-muted)" }}
          >
            Sync AI · Active
          </span>
          {sessionTitle && (
            <span
              className="hidden sm:inline text-xs truncate max-w-[36vw]"
              style={{ color: "var(--color-text-faint)" }}
              title={sessionTitle}
            >
              · {sessionTitle}
            </span>
          )}
        </div>
      </div>

      {/* ── Messages ────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto pt-6 pb-48 md:pb-52 chat-scroll-fog"
      >
        <div className="max-w-4xl mx-auto px-6 space-y-6">
          {messages.length === 0 && isHydrating && !isLoading && (
            <div className="space-y-4 pt-4" aria-label="Loading conversation">
              <div className="h-16 w-2/3 ml-auto rounded-3xl skeleton-shimmer" />
              <div className="h-28 w-5/6 rounded-3xl skeleton-shimmer" />
              <div className="h-16 w-1/2 ml-auto rounded-3xl skeleton-shimmer" />
            </div>
          )}

          {messages.length === 0 && sessionNotFound && !isLoading && (
            <div className="flex flex-col items-center justify-center text-center py-16 px-4 space-y-4">
              <p className="text-sm font-medium" style={{ color: "var(--color-text-secondary)" }}>
                This conversation could not be found or was deleted.
              </p>
              {onNewChat && (
                <button
                  type="button"
                  onClick={onNewChat}
                  className="px-4 py-2 rounded-full text-xs font-medium transition-all cursor-pointer glass-pill hover:border-indigo-400/50"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  Start a new chat
                </button>
              )}
            </div>
          )}
          {messages.map((message) => (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className={`flex gap-4 p-5 rounded-3xl ${
                message.role === "assistant" ? "chat-fog-assistant" : "chat-fog-user"
              }`}
            >
              {/* Avatar */}
              <div
                className="relative z-10 w-8 h-8 rounded-full shrink-0 flex items-center justify-center overflow-hidden"
                style={
                  message.role === "user"
                    ? userProfile?.profile_url
                      ? { border: "1px solid var(--color-border-secondary)", background: "var(--color-user-avatar-bg)" }
                      : { background: "var(--color-user-avatar-bg)" }
                    : {
                        backgroundImage: `linear-gradient(to bottom right, var(--color-bot-avatar-from), var(--color-bot-avatar-to))`,
                        border: "1px solid var(--color-border-secondary)",
                      }
                }
              >
                {message.role === "user" ? (
                  <UserAvatar profileUrl={userProfile?.profile_url} name={userProfile?.name} />
                ) : (
                  <Bot size={16} style={{ color: "var(--color-text-tertiary)" }} />
                )}
              </div>

              {/* Content */}
              <div className="relative z-10 flex-1 min-w-0 space-y-2">
                <div
                  className={`prose max-w-none prose-p:leading-relaxed text-[15px] ${
                    theme === "dark" ? "prose-invert" : ""
                  }`}
                  style={{ color: "var(--color-text-primary)" }}
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                    components={{
                      a({ href, children }) {
                        if (message.role === "assistant" && href?.startsWith("#pdf-source-")) {
                          const id = href.slice("#pdf-source-".length);
                          if (!isValidSessionId(id)) return <span>{children}</span>;
                          return (
                            <button type="button" aria-label={`Open PDF citation ${children}`}
                              className="cursor-pointer rounded px-1 text-xs font-semibold underline"
                              style={{ color: "var(--color-accent)" }}
                              onClick={() => setPassageId(id)}>
                              [{children}]
                            </button>
                          );
                        }
                        if (!isSafeLinkHref(href)) {
                          return <span>{children}</span>;
                        }
                        return (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:opacity-80"
                          >
                            {children}
                          </a>
                        );
                      },
                      code({ className, children, ref, ...props }: React.ComponentPropsWithRef<"code"> & { className?: string }) {
                        const match = /language-([^\s]+)/.exec(className || "");
                        const codeString = String(children).replace(/\n$/, "");
                        const isBlock = Boolean(match) || codeString.includes("\n");
                        const language = match?.[1] || "text";

                        return isBlock ? (
                          <div
                            className="relative group rounded-xl overflow-hidden my-4"
                            style={{ border: "1px solid var(--color-border-primary)" }}
                          >
                            {/* Code header */}
                            <div
                              className="flex items-center justify-between px-4 py-2"
                              style={{
                                background: "var(--color-bg-code-header)",
                                borderBottom: "1px solid var(--color-border-subtle)",
                              }}
                            >
                              <div className="flex items-center gap-2">
                                <Terminal
                                  size={12}
                                  style={{ color: "var(--color-text-faint)" }}
                                />
                                <span
                                  className="text-[10px] uppercase tracking-widest font-bold"
                                  style={{ color: "var(--color-text-faint)" }}
                                >
                                  {language}
                                </span>
                              </div>
                              <CopyButton text={codeString} />
                            </div>
                            <SyntaxHighlighter
                              style={theme === "dark" ? darkCodeTheme : lightCodeTheme}
                              language={language}
                              PreTag="div"
                              customStyle={{
                                margin: 0,
                                background: "var(--color-bg-code)",
                                padding: "16px",
                                fontSize: "13px",
                                fontFamily: JETBRAINS_MONO_FAMILY,
                              }}
                            >
                              {codeString}
                            </SyntaxHighlighter>
                          </div>
                        ) : (
                          <code
                            className={`${className || ""} px-1.5 py-0.5 rounded text-[13px]`}
                            style={{
                              background: "var(--color-active-bg)",
                              color: "var(--color-code-inline)",
                            }}
                            {...props}
                          >
                            {children}
                          </code>
                        );
                      },
                    }}
                  >
                    {message.content}
                  </ReactMarkdown>
                </div>

                {/* Action bar for assistant messages */}
                {message.role === "assistant" && (
                  <div
                    className="flex items-center gap-2 mt-4 pt-3"
                    style={{ borderTop: "1px solid var(--color-border-subtle)" }}
                  >
                    {message.query && <motion.button
                      type="button"
                      whileHover={{ scale: 1.15 }}
                      whileTap={{ scale: 0.88 }}
                      onClick={() => {
                        setImprovementText("");
                        setFeedbackTarget(message);
                      }}
                      className="p-1 transition-all cursor-pointer opacity-35 grayscale brightness-75 hover:opacity-100 hover:grayscale-0 hover:brightness-100"
                      title="Needs improvement"
                      aria-label="Needs improvement"
                    >
                      <img src="/Dislike.svg" alt="Needs improvement" className="w-[15px] h-[15px]" />
                    </motion.button>}

                    <div className="ml-auto flex items-center gap-1.5">
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.15 }}
                        whileTap={{ scale: 0.88 }}
                        onClick={() => handlePlayAudio(message.id, readableAnswer(message.content))}
                        className={`p-1 transition-all cursor-pointer ${
                          loadingAudioId === message.id || playingAudioId === message.id
                            ? "opacity-100"
                            : "opacity-35 grayscale brightness-75 hover:opacity-100 hover:grayscale-0 hover:brightness-100"
                        }`}
                        title={
                          loadingAudioId === message.id
                            ? "Generating voice..."
                            : playingAudioId === message.id
                              ? "Stop playback"
                              : "Play response"
                        }
                        aria-label={
                          loadingAudioId === message.id
                            ? "Generating voice"
                            : playingAudioId === message.id
                              ? "Stop playback"
                              : "Play response"
                        }
                      >
                        {loadingAudioId === message.id ? (
                          <Loader2 size={15} className="animate-spin text-indigo-400" />
                        ) : playingAudioId === message.id ? (
                          <MovingAudioWaves size="sm" />
                        ) : (
                          <img src="/Audio%20waves.svg" alt="Play response" className="w-4 h-4" />
                        )}
                      </motion.button>
                      <CopyButton text={readableAnswer(message.content)} />
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          ))}

          {/* ── Loading / Typing / PDF Upload indicator ──────── */}
          {isLoading && (loadingKind === "upload" || !messages.length || messages[messages.length - 1].role !== "assistant" || !messages[messages.length - 1].content) && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex gap-4 p-5 rounded-3xl chat-fog-assistant"
            >
              <div
                className="relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundImage: `linear-gradient(to bottom right, var(--color-bot-avatar-from), var(--color-bot-avatar-to))`,
                  border: "1px solid var(--color-border-secondary)",
                }}
              >
                <Bot size={16} style={{ color: "var(--color-text-muted)" }} />
              </div>
              {loadingKind === "upload" ? (
                <div className="relative z-10 flex items-center gap-2.5 pt-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
                  <Loader2 size={15} className="animate-spin text-indigo-400" />
                  <span>Uploading &amp; indexing PDF...</span>
                </div>
              ) : (
                <div className="relative z-10 flex items-center gap-1.5 pt-2">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>

      {/* ── Input Area ──────────────────────────────────────── */}
      <div
        className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 px-4 md:px-6 pb-4 md:pb-6 pt-4"
      >
        <div className="pointer-events-auto max-w-4xl mx-auto space-y-3 relative">
          {/* Scroll to bottom button */}
          <AnimatePresence>
            {showScrollBottom && (
              <motion.button
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.9 }}
                transition={{ duration: 0.2 }}
                onClick={() => scrollToBottom(true)}
                aria-label="Scroll to bottom"
                className="absolute -top-12 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors z-20 glass-panel"
                style={{
                  color: "var(--color-text-primary)",
                }}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <ArrowDown size={14} />
                <span>Scroll to bottom</span>
              </motion.button>
            )}
          </AnimatePresence>

          {/* Action button — stop or regenerate */}
          {isLoading ? (
            <div className="flex justify-center">
              <motion.button
                whileHover={{ scale: 1.04, y: -1 }}
                whileTap={{ scale: 0.96, y: 0 }}
                transition={{ type: "spring", stiffness: 400, damping: 25 }}
                onClick={onStop}
                className="flex items-center gap-2 px-5 py-2 rounded-full text-sm font-medium transition-all cursor-pointer glass-pill"
                style={{
                  borderColor: "var(--glass-border-vibrant)",
                  color: "var(--color-text-primary)",
                }}
              >
                <StopCircle size={16} />
                {loadingKind === "upload" ? "Cancel upload" : "Stop generating"}
              </motion.button>
            </div>
          ) : (
            canRegenerate && (
              <div className="flex justify-center">
                <motion.button
                  whileHover={{ scale: 1.04, y: -1 }}
                  whileTap={{ scale: 0.96, y: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 25 }}
                  onClick={() => onRegenerate?.().catch(error => {
                    showToast("error", error instanceof Error ? error.message : "Could not regenerate this reply.");
                  })}
                  disabled={!isLoggedIn}
                  className="flex items-center gap-2 px-5 py-2 rounded-full text-sm font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed glass-pill"
                  style={{
                    borderColor: "var(--glass-border-vibrant)",
                    color: "var(--color-text-primary)",
                  }}
                >
                  <RotateCcw size={16} />
                  Regenerate
                </motion.button>
              </div>
            )
          )}

          <ChatInput
            onSend={onSend}
            onUploadPdf={onUploadPdf}
            isLoading={isLoading}
            isDisabled={!isLoggedIn}
          />
        </div>
      </div>

      {/* ── Need Improvement Modal ───────────────────────────── */}
      <AnimatePresence>
        {improvementModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
            style={{ background: "var(--color-overlay)" }}
            onClick={() => { if (!submittingFeedback) setFeedbackTarget(null); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl p-6 glass-panel space-y-4"
              style={{
                background: "var(--glass-drawer-bg)",
                borderColor: "var(--glass-border-vibrant)",
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img src="/Dislike.svg" alt="Need improvement" className="w-5 h-5" />
                  <h3
                    className="text-base font-semibold"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    Need Improvement
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => { if (!submittingFeedback) setFeedbackTarget(null); }}
                  aria-label="Close modal"
                  className="p-1 transition-opacity cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: "var(--color-text-tertiary)" }}
                >
                  <X size={16} />
                </button>
              </div>

              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--color-text-muted)" }}
              >
                Submitting emails your display name, suggestion, question, and this response to the Sync AI team.
              </p>

              <form onSubmit={handleImprovementSubmit} className="space-y-3">
                <textarea
                  rows={4}
                  maxLength={MAX_FEEDBACK_CHARS}
                  value={improvementText}
                  onChange={(e) => handleImprovementTextChange(e.target.value)}
                  placeholder="Write your feedback here..."
                  className="w-full rounded-xl p-3 text-sm resize-none glass-pill focus:outline-none"
                  style={{
                    color: "var(--color-text-primary)",
                    borderColor: "var(--glass-border)",
                  }}
                />
                <div className="flex items-center justify-between">
                  <span
                    className="text-[11px]"
                    style={{
                      color:
                        improvementText.length >= MAX_FEEDBACK_CHARS
                          ? "var(--color-red-text-hover)"
                          : "var(--color-text-faint)",
                    }}
                  >
                    {improvementText.length} / {MAX_FEEDBACK_CHARS} chars
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => { if (!submittingFeedback) setFeedbackTarget(null); }}
                      className="px-4 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer glass-pill"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingFeedback || improvementText.trim().length === 0 || improvementText.length > MAX_FEEDBACK_CHARS}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {submittingFeedback ? "Sending…" : "Send"}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Toast Notification ──────────────────────────────── */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl text-xs font-medium glass-panel ${
              toast.type === "success"
                ? "!border-emerald-500/45"
                : "!border-rose-500/45"
            }`}
            style={{ color: "var(--color-text-primary)" }}
            role="status"
          >
            {toast.type === "success" ? (
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle size={16} className="text-rose-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
