"use client";

import React, { useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";

interface ChatInputProps {
  onSend: (message: string) => void;
  onUploadPdf?: (file: File) => void;
  isLoading?: boolean;
  isDisabled?: boolean;
  /** If true, center the input for the home screen layout */
  variant?: "home" | "chat";
}

export default function ChatInput({
  onSend,
  onUploadPdf,
  isLoading,
  isDisabled = false,
  variant = "chat",
}: ChatInputProps) {
  const [input, setInput] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (input.trim() && !isLoading) {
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUploadPdf) {
      if (file.size > 10 * 1024 * 1024) {
        window.alert("Warning: The file is larger than 10MB. It might take longer to process.");
      }
      onUploadPdf(file);
      e.target.value = ""; // reset so same file can be re-uploaded
    }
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

  return (
    <div className={`w-full ${variant === "home" ? "max-w-2xl" : "max-w-4xl"} mx-auto px-3 sm:px-4`}>
      <form
        onSubmit={handleSubmit}
        className="relative flex items-end gap-2 p-2.5 sm:p-3 rounded-2xl transition-all duration-300 ease-out backdrop-blur-2xl saturate-150"
        style={{
          background: "var(--glass-bg)",
          border: isFocused
            ? "1px solid var(--glass-border-vibrant)"
            : "1px solid var(--glass-border)",
          boxShadow: isFocused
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
              disabled={isDisabled}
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
          {/* Send Button */}
          <motion.button
            whileHover={{ scale: input.trim() && !isLoading && !isDisabled ? 1.06 : 1 }}
            whileTap={{ scale: input.trim() && !isLoading && !isDisabled ? 0.92 : 1 }}
            transition={{ type: "spring", stiffness: 450, damping: 25 }}
            type="submit"
            disabled={!input.trim() || isLoading || isDisabled}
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
