"use client";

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
  Copy,
  Check,
  RotateCcw,
  ThumbsUp,
  ThumbsDown,
  Terminal,
  StopCircle,
  ArrowDown,
} from "lucide-react";
import type { Message } from "@/types";
import { sendFeedback } from "@/lib/api";
import ChatInput from "./ChatInput";
import { useTheme } from "./ThemeProvider";

interface ChatViewProps {
  messages: Message[];
  isLoading: boolean;
  onSend: (message: string) => void;
  onStop?: () => void;
  onRegenerate?: () => void;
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

  if (profileUrl && !error) {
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
    await navigator.clipboard.writeText(text);
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 2000);
  }, [text]);

  return (
    <button
      onClick={handleCopy}
      className="transition-colors cursor-pointer"
      style={{ color: "var(--color-text-ghost)" }}
    >
      {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
    </button>
  );
}

export default function ChatView({
  messages,
  isLoading,
  onSend,
  onStop,
  onRegenerate,
  onUploadPdf,
  isLoggedIn,
  userProfile,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();

  const [feedback, setFeedback] = useState<Record<string, "up" | "down">>({});
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const isAtBottomRef = useRef(true);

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

  // Jitter-free auto-scroll during streaming (auto without animation queuing)
  // and smooth scroll on message completion or user prompt
  useEffect(() => {
    if (!scrollRef.current) return;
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

  const handleFeedback = useCallback(async (messageId: string, rating: "up" | "down") => {
    const current = feedback[messageId];
    if (current === rating) return;
    setFeedback((prev) => ({ ...prev, [messageId]: rating }));
    try {
      await sendFeedback(messageId, rating);
    } catch (err) {
      console.error("Failed to submit feedback", err);
    }
  }, [feedback]);

  return (
    <div
      className="flex-1 flex flex-col h-dvh overflow-hidden"
      style={{ background: "var(--color-bg-primary)" }}
    >
      {/* ── Header ──────────────────────────────────────────── */}
      <div
        className="h-14 flex items-center justify-between px-6 backdrop-blur-md z-10 shrink-0"
        style={{
          borderBottom: "1px solid var(--color-border-subtle)",
          background: "color-mix(in srgb, var(--color-bg-primary) 80%, transparent)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <div
            className="w-2 h-2 rounded-full animate-pulse"
            style={{ background: "var(--color-status-active)" }}
          />
          <span
            className="font-sync-ai text-[13px] font-medium tracking-wide"
            style={{ color: "var(--color-text-muted)" }}
          >
            Sync AI · Active
          </span>
        </div>
      </div>

      {/* ── Messages ────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto pt-6 pb-4 md:pb-5"
      >
        <div className="max-w-4xl mx-auto px-6 space-y-6">
          {messages.map((message) => (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 10, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex gap-4 p-5 rounded-2xl"
              style={
                message.role === "assistant"
                  ? {
                      background: "var(--color-surface-glass)",
                      border: "1px solid var(--color-border-primary)",
                    }
                  : {}
              }
            >
              {/* Avatar */}
              <div
                className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center overflow-hidden"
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
              <div className="flex-1 min-w-0 space-y-2">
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
                      code({ className, children, ref, ...props }: React.ComponentPropsWithRef<"code"> & { className?: string }) {
                        const match = /language-(\w+)/.exec(className || "");
                        const codeString = String(children).replace(/\n$/, "");
                        const isInline = !match;

                        return !isInline && match ? (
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
                                  {match[1]}
                                </span>
                              </div>
                              <CopyButton text={codeString} />
                            </div>
                            <SyntaxHighlighter
                              style={theme === "dark" ? vscDarkPlus : vs}
                              language={match[1]}
                              PreTag="div"
                              customStyle={{
                                margin: 0,
                                background: "var(--color-bg-code)",
                                padding: "16px",
                                fontSize: "13px",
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
                    <motion.button
                      whileHover={{ scale: 1.15 }}
                      whileTap={{ scale: 0.85 }}
                      onClick={() => handleFeedback(message.id, "up")}
                      className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                        feedback[message.id] === "up"
                          ? "text-emerald-400 bg-emerald-500/15 border border-emerald-500/30"
                          : "hover:text-zinc-200 hover:bg-white/5"
                      }`}
                      style={{
                        color: feedback[message.id] === "up" ? undefined : "var(--color-text-ghost)",
                      }}
                      title="Helpful response"
                      aria-label="Thumbs up"
                    >
                      <ThumbsUp size={15} />
                    </motion.button>
                    <motion.button
                      whileHover={{ scale: 1.15 }}
                      whileTap={{ scale: 0.85 }}
                      onClick={() => handleFeedback(message.id, "down")}
                      className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                        feedback[message.id] === "down"
                          ? "text-rose-400 bg-rose-500/15 border border-rose-500/30"
                          : "hover:text-zinc-200 hover:bg-white/5"
                      }`}
                      style={{
                        color: feedback[message.id] === "down" ? undefined : "var(--color-text-ghost)",
                      }}
                      title="Needs improvement"
                      aria-label="Thumbs down"
                    >
                      <ThumbsDown size={15} />
                    </motion.button>
                    <div className="ml-auto">
                      <CopyButton text={message.content} />
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          ))}

          {/* ── Loading / Typing indicator ───────────────────── */}
          {isLoading && (!messages.length || messages[messages.length - 1].role !== "assistant" || !messages[messages.length - 1].content) && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex gap-4 p-5 rounded-2xl"
              style={{
                background: "var(--color-surface-glass)",
                border: "1px solid var(--color-border-primary)",
              }}
            >
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundImage: `linear-gradient(to bottom right, var(--color-bot-avatar-from), var(--color-bot-avatar-to))`,
                  border: "1px solid var(--color-border-secondary)",
                }}
              >
                <Bot size={16} style={{ color: "var(--color-text-muted)" }} />
              </div>
              <div className="flex items-center gap-1.5 pt-2">
                <span className="typing-dot" />
                <span className="typing-dot" />
                <span className="typing-dot" />
              </div>
            </motion.div>
          )}
        </div>
      </div>

      {/* ── Input Area ──────────────────────────────────────── */}
      <div
        className="mt-auto relative z-10 px-4 md:px-6 pb-4 md:pb-6 pt-2 shrink-0"
        style={{
          background: `linear-gradient(to top, var(--gradient-input-from), var(--gradient-input-via), transparent)`,
        }}
      >
        <div className="max-w-4xl mx-auto space-y-3 relative">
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
                className="absolute -top-12 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full shadow-lg backdrop-blur-md text-xs font-medium cursor-pointer transition-colors z-20"
                style={{
                  background: "var(--color-bg-elevated)",
                  border: "1px solid var(--color-border-secondary)",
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
                className="flex items-center gap-2 px-5 py-2 rounded-full text-sm font-medium transition-all cursor-pointer shadow-md"
                style={{
                  background: "var(--color-hover-bg)",
                  border: "1px solid var(--color-border-secondary)",
                  color: "var(--color-text-primary)",
                }}
              >
                <StopCircle size={16} />
                Stop generating
              </motion.button>
            </div>
          ) : (
            messages.length > 0 && (
              <div className="flex justify-center">
                <motion.button
                  whileHover={{ scale: 1.04, y: -1 }}
                  whileTap={{ scale: 0.96, y: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 25 }}
                  onClick={onRegenerate}
                  disabled={!isLoggedIn}
                  className="flex items-center gap-2 px-5 py-2 rounded-full text-sm font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                  style={{
                    background: "var(--color-hover-bg)",
                    border: "1px solid var(--color-border-secondary)",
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
    </div>
  );
}
