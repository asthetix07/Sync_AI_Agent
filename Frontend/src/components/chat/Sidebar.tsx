"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  MessageSquare,
  ChevronRight,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import type { ChatSession } from "@/types";
import { isSafeImageUrl } from "@/lib/url";
interface SidebarProps {
  sessions: ChatSession[];
  currentSessionId: string | null;
  loadingSessionIds?: Record<string, "chat" | "upload">;
  isHydratingSessions?: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onLogout: () => void;
  onSettings: () => void;
  isLoggedIn: boolean;
  userProfile?: { name: string | null; email: string; profile_url?: string | null } | null;
  onProfileUpdated?: (newProfileUrl: string) => void;
}

export default function Sidebar({
  sessions,
  currentSessionId,
  loadingSessionIds = {},
  isHydratingSessions = false,
  isOpen,
  onToggle,
  onClose,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onLogout,
  onSettings,
  isLoggedIn,
  userProfile,
}: SidebarProps) {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  // Reset avatar error when profile URL changes
  useEffect(() => {
    setAvatarError(false);
  }, [userProfile?.profile_url]);

  // Detect mobile viewport
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Close confirmation dialogs or sidebar drawer on Escape
  useEffect(() => {
    if (!isOpen && !showLogoutConfirm && !deleteConfirmId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (deleteConfirmId) {
        setDeleteConfirmId(null);
      } else if (showLogoutConfirm) {
        setShowLogoutConfirm(false);
      } else if (isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, showLogoutConfirm, deleteConfirmId, onClose]);

  return (
    <>
    {/* ── Mobile: Floating hamburger button (only when sidebar is closed) ── */}
    <AnimatePresence>
      {isMobile && !isOpen && isLoggedIn && (
        <motion.button
          key="mobile-hamburger"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          id="sidebar-toggle-mobile"
          onClick={onToggle}
          className="fixed top-3 right-3 z-50 p-2.5 rounded-xl cursor-pointer glass-panel"
          style={{
            color: "var(--color-text-primary)",
          }}
        >
          <Menu size={20} />
        </motion.button>
      )}
    </AnimatePresence>

    {/* ── Desktop: Fixed-width 68px rail (keeps chat layout stationary when drawer opens) ── */}
    {!isMobile && (
      <aside
        aria-label="Sidebar controls"
        className="hidden md:flex relative z-20 flex-col h-dvh w-[68px] shrink-0 overflow-hidden backdrop-blur-2xl"
        style={{
          background: isOpen ? "transparent" : "var(--glass-bg)",
          borderLeft: isOpen ? "1px solid transparent" : "1px solid var(--glass-border)",
          boxShadow: isOpen ? "none" : "inset 1px 0 0 rgba(255, 255, 255, 0.08)",
        }}
      >
        {!isOpen && (
          <>
            <div className="flex flex-col items-center gap-2 p-4">
              <button
                id="sidebar-toggle"
                onClick={isLoggedIn ? onToggle : undefined}
                disabled={!isLoggedIn}
                className={`p-2 transition-all ${!isLoggedIn ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer opacity-75 hover:opacity-100 hover:scale-105'}`}
                style={{ color: "var(--color-text-primary)" }}
                aria-label="Open chat history"
                title="Chat history"
              >
                <Menu size={20} />
              </button>

              {isLoggedIn && (
                <motion.button
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={onNewChat}
                  className="p-2 rounded-xl transition-all cursor-pointer opacity-75 hover:opacity-100 hover:bg-white/10"
                  style={{ color: "var(--color-text-primary)" }}
                  aria-label="New chat"
                  title="New chat"
                >
                  <Plus size={19} />
                </motion.button>
              )}
            </div>

            <div className="flex-1" />

            <div
              className="p-3 space-y-2"
              style={{ borderTop: "1px solid var(--glass-border)" }}
            >
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.95 }}
                onClick={onSettings}
                className="flex items-center justify-center w-full p-2 transition-all cursor-pointer opacity-75 hover:opacity-100"
                style={{ color: "var(--color-text-muted)" }}
                title="Settings"
                aria-label="Settings"
              >
                <img
                  src="/icons8-settings.svg"
                  alt="Settings"
                  className="w-[20px] h-[20px]"
                  style={{ filter: "var(--color-settings-icon-filter)" }}
                />
              </motion.button>

              {isLoggedIn && (
                <motion.button
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setShowLogoutConfirm(true)}
                  className="flex items-center justify-center w-full p-2 transition-all cursor-pointer opacity-75 hover:opacity-100"
                  style={{ color: "var(--color-red-text)" }}
                  title="Logout"
                  aria-label="Logout"
                >
                  <LogOut size={18} />
                </motion.button>
              )}

              <button
                type="button"
                onClick={isLoggedIn ? onSettings : undefined}
                disabled={!isLoggedIn}
                title={isLoggedIn ? (userProfile?.name || "Account settings") : undefined}
                aria-label={isLoggedIn ? "Account settings" : "User avatar"}
                className={`flex items-center justify-center w-full py-1 mt-2 ${
                  isLoggedIn ? "cursor-pointer hover:opacity-90 transition-opacity" : "cursor-default"
                }`}
              >
                {isLoggedIn && isSafeImageUrl(userProfile?.profile_url) && !avatarError ? (
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center overflow-hidden shrink-0"
                    style={{ border: "1px solid var(--glass-border-vibrant)" }}
                  >
                    <img
                      src={userProfile.profile_url}
                      alt="User"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                    />
                  </div>
                ) : (
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center overflow-hidden shrink-0">
                    <img src="/icons8-user.svg" alt="User" className="w-[18px] h-[18px]" />
                  </div>
                )}
              </button>
            </div>
          </>
        )}
      </aside>
    )}

    {/* ── Backdrop overlay when chat history drawer is open ── */}
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-40 backdrop-blur-[2px]"
          style={{ background: isMobile ? "var(--color-overlay)" : "rgba(0, 0, 0, 0.22)" }}
          onClick={onClose}
        />
      )}
    </AnimatePresence>

    {/* ── Overlay Glassmorphism Chat History Panel (never shifts chat screen) ── */}
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          key="sidebar-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Chat history"
          initial={{ x: "100%", opacity: 0.6 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: "100%", opacity: 0.6 }}
          transition={{ type: "spring", damping: 30, stiffness: 320 }}
          className="fixed top-0 right-0 z-50 flex flex-col h-dvh w-[85vw] md:w-[30vw] md:min-w-[320px] overflow-hidden glass-drawer"
        >
      {/* Subtle vibrant accent glow inside the glass history drawer */}
      <div
        className="pointer-events-none absolute -top-20 -right-16 w-56 h-56 rounded-full blur-3xl opacity-35"
        style={{ background: "radial-gradient(circle, rgba(99, 102, 241, 0.55), rgba(6, 182, 212, 0.25), transparent 70%)" }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 -left-16 w-56 h-56 rounded-full blur-3xl opacity-30"
        style={{ background: "radial-gradient(circle, rgba(168, 85, 247, 0.5), transparent 70%)" }}
        aria-hidden="true"
      />

      {/* ── Header ──────────────────────────────────────────── */}
      <div className="relative z-10 flex items-center gap-3 p-4 h-16" style={{ borderBottom: "1px solid var(--glass-border)" }}>
        <button
          id="sidebar-toggle-close"
          onClick={isLoggedIn ? onClose : undefined}
          disabled={!isLoggedIn}
          className={`p-2 transition-all ${!isLoggedIn ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer opacity-75 hover:opacity-100 hover:scale-105'}`}
          style={{ color: "var(--color-text-primary)" }}
          aria-label="Close chat history"
        >
          {isMobile ? <X size={20} /> : <ChevronRight size={20} />}
        </button>
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="font-sync-ai font-semibold text-lg tracking-tight bg-clip-text text-transparent"
          style={{
            backgroundImage: "linear-gradient(to right, var(--gradient-brand-from), var(--gradient-brand-to))",
          }}
        >
          Sync AI
        </motion.span>
      </div>

      {/* ── New Chat Button ─────────────────────────────────── */}
      <div className="relative z-10 px-3 mt-3 mb-4">
        <motion.button
          id="new-chat-btn"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => { onNewChat(); onClose(); }}
          className="flex items-center gap-3 w-full p-3 rounded-xl transition-all group cursor-pointer glass-pill hover:border-indigo-400/50"
          style={{
            color: "var(--color-text-primary)",
          }}
        >
          <Plus
            size={20}
            className="group-hover:text-indigo-400 transition-colors"
            style={{ color: "var(--color-text-tertiary)" }}
          />
          <span
            className="text-sm font-medium transition-colors"
            style={{ color: "var(--color-text-secondary)" }}
          >
            New Chat
          </span>
        </motion.button>
      </div>

      {/* ── Sessions List ───────────────────────────────────── */}
      <div className="relative z-10 flex-1 overflow-y-auto px-3 space-y-1.5">
        {isHydratingSessions && sessions.length === 0 ? (
          <div className="space-y-2 pt-1" aria-label="Loading conversations">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 rounded-xl skeleton-shimmer" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <p
            className="text-xs text-center mt-8 px-4"
            style={{ color: "var(--color-text-ghost)" }}
          >
            No conversations yet. Start a new chat!
          </p>
        ) : null}
        {sessions.map((session) => {
          const isSessionBusy = Boolean(loadingSessionIds[session.id]);
          return (
          <div key={session.id} className="group relative">
            <motion.button
              whileHover={{ x: 2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => { onSelectSession(session.id); onClose(); }}
              className="flex items-center gap-3 w-full p-3 pr-10 rounded-xl transition-all text-left cursor-pointer backdrop-blur-md"
              style={
                currentSessionId === session.id
                  ? {
                      background: "linear-gradient(135deg, rgba(99, 102, 241, 0.22), rgba(6, 182, 212, 0.12))",
                      color: "var(--color-text-primary)",
                      border: "1px solid var(--glass-border-vibrant)",
                      boxShadow: "var(--glass-highlight)",
                    }
                  : {
                      background: "transparent",
                      color: "var(--color-text-tertiary)",
                      border: "1px solid transparent",
                    }
              }
            >
              <MessageSquare size={18} className="shrink-0" />
              <span className="text-sm truncate font-medium flex-1">
                {session.title || "Untitled Chat"}
              </span>
              {isSessionBusy && (
                <span
                  className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0"
                  title="Generating response"
                />
              )}
            </motion.button>

            {/* Delete button — always visible on mobile, hover reveal + scale effect on desktop */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.15 }}
              whileTap={{ scale: 0.9 }}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteConfirmId(session.id);
              }}
              aria-label="Delete chat"
              title="Delete chat"
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 transition-all cursor-pointer ${
                isMobile ? "opacity-75 hover:opacity-100" : "opacity-0 group-hover:opacity-75 hover:!opacity-100"
              }`}
            >
              <img src="/Delete.svg" alt="Delete" className="w-4 h-4" />
            </motion.button>
          </div>
          );
        })}
      </div>

      {/* ── Footer / User Profile ───────────────────────────── */}
      <div
        className="relative z-10 p-3 space-y-2"
        style={{
          borderTop: "1px solid var(--glass-border)",
          paddingBottom: isMobile ? "calc(0.75rem + env(safe-area-inset-bottom, 16px))" : "0.75rem",
        }}
      >
        {/* Settings button */}
        <motion.button
          whileHover={{ x: 2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => { onSettings(); onClose(); }}
          className="flex items-center gap-3 w-full p-2.5 rounded-xl transition-all cursor-pointer hover:bg-white/10"
          style={{ color: "var(--color-text-muted)" }}
          title="Settings"
        >
          <img
            src="/icons8-settings.svg"
            alt="Settings"
            className="w-[20px] h-[20px]"
            style={{ filter: "var(--color-settings-icon-filter)" }}
          />
          <span className="text-sm font-medium">Settings</span>
        </motion.button>

        {/* Logout button */}
        {isLoggedIn && (
          <motion.button
            whileHover={{ x: 2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => setShowLogoutConfirm(true)}
            className="flex items-center gap-3 w-full p-2.5 rounded-xl transition-all cursor-pointer hover:bg-red-500/15"
            style={{ color: "var(--color-red-text)" }}
            title="Logout"
          >
            <LogOut size={18} />
            <span className="text-sm font-medium">Logout</span>
          </motion.button>
        )}

        <button
          type="button"
          onClick={() => { if (isLoggedIn) { onSettings(); onClose(); } }}
          disabled={!isLoggedIn}
          className={`flex items-center gap-3 w-full p-2 mt-2 rounded-xl glass-pill text-left transition-all ${
            isLoggedIn ? "cursor-pointer hover:border-indigo-400/40" : "cursor-default"
          }`}
        >
          {isLoggedIn && isSafeImageUrl(userProfile?.profile_url) && !avatarError ? (
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center overflow-hidden shrink-0"
              style={{ border: "1px solid var(--glass-border-vibrant)" }}
            >
              <img
                src={userProfile.profile_url}
                alt="User"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
              />
            </div>
          ) : (
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center overflow-hidden shrink-0">
              <img src="/icons8-user.svg" alt="User" className="w-[18px] h-[18px]" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p
              className="text-sm font-medium truncate"
              style={{ color: "var(--color-text-primary)" }}
            >
              {userProfile?.name || "User Account"}
            </p>
            <p
              className="text-xs truncate"
              style={{ color: "var(--color-text-faint)" }}
            >
              {userProfile?.email || "Free Plan"}
            </p>
          </div>
        </button>

        <div className="flex justify-center gap-4 mt-2 px-2">
          <a
            href="/privacypolicy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] transition-colors"
            style={{ color: "var(--color-text-faint)" }}
          >
            Privacy Policy
          </a>
          <a
            href="/termsofservice"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] transition-colors"
            style={{ color: "var(--color-text-faint)" }}
          >
            Terms of Service
          </a>
        </div>
      </div>
    </motion.aside>
    )}
    </AnimatePresence>

    {/* ── Logout Confirmation Dialog ─────────────────────── */}
    <AnimatePresence>
      {showLogoutConfirm && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm"
          style={{ background: "var(--color-overlay)" }}
          onClick={() => setShowLogoutConfirm(false)}
        >
            <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] rounded-2xl p-6 glass-modal"
          >
            <h3
              className="text-base font-semibold mb-1"
              style={{ color: "var(--color-text-primary)" }}
            >
              Log out?
            </h3>
            <p
              className="text-sm mb-6"
              style={{ color: "var(--color-text-muted)" }}
            >
              Are you sure you want to log out of your account?
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer"
                style={{
                  border: "1px solid var(--color-border-secondary)",
                  color: "var(--color-text-secondary)",
                }}
              >
                Continue
              </button>
              <button
                onClick={() => {
                  setShowLogoutConfirm(false);
                  onLogout();
                }}
                className="flex-1 py-2.5 rounded-xl bg-red-500/90 hover:bg-red-500 text-sm font-medium text-white transition-colors cursor-pointer"
              >
                Logout
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>

    {/* ── Delete Chat Confirmation Dialog ─────────────────── */}
    <AnimatePresence>
      {deleteConfirmId && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm"
          style={{ background: "var(--color-overlay)" }}
          onClick={() => setDeleteConfirmId(null)}
        >
            <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] rounded-2xl p-6 glass-modal"
          >
            <div className="flex items-center gap-2 mb-1">
              <img src="/Delete.svg" alt="Delete" className="w-[18px] h-[18px]" />
              <h3
                className="text-base font-semibold"
                style={{ color: "var(--color-text-primary)" }}
              >
                Delete chat?
              </h3>
            </div>
            <p
              className="text-sm mb-6"
              style={{ color: "var(--color-text-muted)" }}
            >
              This will permanently delete this conversation and all associated data. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer"
                style={{
                  border: "1px solid var(--color-border-secondary)",
                  color: "var(--color-text-secondary)",
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDeleteSession(deleteConfirmId);
                  setDeleteConfirmId(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-red-500/90 hover:bg-red-500 text-sm font-medium text-white transition-colors cursor-pointer"
              >
                Delete
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}
