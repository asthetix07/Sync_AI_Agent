"use client";

import { pdfUploadError } from "@/lib/pdf-upload";

import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Code,
  Database,
  FileText,
  Globe,
} from "lucide-react";
import ChatInput from "./ChatInput";
import HomeGreeting from "./HomeGreeting";

const SUGGESTIONS = [
  {
    label: "Latest news",
    icon: FileText,
    prompt: "What are the latest news today in India ?",
  },
  {
    label: "Write some code",
    icon: Code,
    prompt: "Write a Python script that scrapes news headlines using BeautifulSoup",
  },
  {
    label: "Search the web",
    icon: Globe,
    prompt: "What are the latest developments in AI this week?",
  },
  {
    label: "Data Analysis",
    icon: Database,
    prompt: "Give SQL queries for data analysis",
  },
];

interface HomeViewProps {
  onSend: (message: string) => void;
  onUploadPdf?: (file: File) => void;
  isLoggedIn: boolean;
  name?: string | null;
  greetingVisit?: number;
  heroActions?: React.ReactNode;
  bottomFooter?: React.ReactNode;
}

export default function HomeView({
  onSend,
  onUploadPdf,
  isLoggedIn,
  name,
  greetingVisit,
  heroActions,
  bottomFooter,
}: HomeViewProps) {
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const dropErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (dropErrorTimerRef.current) clearTimeout(dropErrorTimerRef.current);
    };
  }, []);

  const showDropError = (msg: string) => {
    setDropError(msg);
    if (dropErrorTimerRef.current) clearTimeout(dropErrorTimerRef.current);
    dropErrorTimerRef.current = setTimeout(() => setDropError(null), 4000);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onUploadPdf || !isLoggedIn) return;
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
    if (!onUploadPdf || !isLoggedIn) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    const error = pdfUploadError(file);
    if (error) {
      showDropError(error);
      return;
    }
    setDropError(null);
    onUploadPdf(file);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col relative overflow-hidden"
    >
      {/* Drag-and-drop overlay */}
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
            <div className="px-6 py-4 rounded-2xl glass-modal text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
              Drop PDF to start a document chat
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drop validation error */}
      <AnimatePresence>
        {dropError && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl glass-modal text-xs font-medium !border-rose-500/45"
            style={{ color: "var(--color-red-text-hover)" }}
            role="status"
          >
            {dropError}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Background glow orbs */}
      <div className="glow-orb" />

      <div className="flex-1 flex flex-col items-center overflow-y-auto px-6 pt-14 pb-4 md:py-6 z-10">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="w-full max-w-2xl my-auto text-center space-y-4 md:space-y-6"
        >
          <HomeGreeting key={greetingVisit} name={isLoggedIn ? name : null} />

          {/* Heading */}
          <h1 className="text-3xl md:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.15] text-center">
            <span
              className="bg-clip-text text-transparent"
              style={{
                backgroundImage: "linear-gradient(to bottom, var(--gradient-heading-from), var(--gradient-heading-to))",
              }}
            >
              What can{" "}
            </span>
            <span
              className="font-sync-ai font-semibold tracking-tight bg-clip-text text-transparent inline-block transform translate-y-[-2px] mx-1"
              style={{
                backgroundImage: "linear-gradient(to right, var(--gradient-brand-from), var(--gradient-brand-to))",
              }}
            >
              Sync AI
            </span>
            <span
              className="bg-clip-text text-transparent block sm:inline"
              style={{
                backgroundImage: "linear-gradient(to bottom, var(--gradient-heading-from), var(--gradient-heading-to))",
              }}
            >
              {" "}help you with?
            </span>
          </h1>

          {/* Purpose description — only shown for logged-out users (required for Google OAuth branding verification) */}
          {!isLoggedIn && (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 }}
              className="text-base md:text-lg leading-relaxed max-w-xl mx-auto"
              style={{ color: "var(--color-text-tertiary)" }}
            >
              Sync AI is an AI-powered assistant that helps you search the web,
              write code, and get answers — all in one place
              with persistent memory across conversations.
            </motion.p>
          )}

          {/* Suggestion Chips */}
          <div className="flex flex-wrap justify-center gap-2 md:gap-2.5 pt-1 md:pt-2">
            {SUGGESTIONS.map((item, index) => (
              <motion.button
                key={index}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 + index * 0.08, duration: 0.3 }}
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                disabled={!isLoggedIn}
                onClick={() => onSend(item.prompt)}
                className="flex items-center gap-2 px-3.5 py-2 md:px-4 md:py-2 rounded-full transition-all duration-200 group cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-lg glass-pill"
                style={{
                  borderColor: "var(--glass-border)",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "linear-gradient(135deg, rgba(99, 102, 241, 0.18), rgba(6, 182, 212, 0.10))";
                  e.currentTarget.style.borderColor = "var(--glass-border-vibrant)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "var(--glass-bg-subtle)";
                  e.currentTarget.style.borderColor = "var(--glass-border)";
                }}
              >
                <item.icon
                  size={15}
                  style={{ color: "var(--color-text-faint)" }}
                  className="group-hover:text-indigo-400 group-hover:scale-110 transition-all duration-200"
                />
                <span
                  className="text-xs md:text-sm font-medium transition-colors duration-200"
                  style={{ color: "var(--color-text-tertiary)" }}
                >
                  {item.label}
                </span>
              </motion.button>
            ))}
          </div>

          {heroActions}
        </motion.div>
      </div>

      {/* Bottom Chat Input */}
      <div
        className={`shrink-0 w-full z-20 px-4 md:px-6 pt-2 ${
          bottomFooter ? "pb-3 md:pb-4" : "pb-4 md:pb-6"
        }`}
      >
        <ChatInput onSend={onSend} onUploadPdf={onUploadPdf} variant="chat" isDisabled={!isLoggedIn} />
        {bottomFooter}
      </div>
    </div>
  );
}
