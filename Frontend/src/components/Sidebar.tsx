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
  Trash2,
} from "lucide-react";
import type { ChatSession } from "@/types";
interface SidebarProps {
  sessions: ChatSession[];
  currentSessionId: string | null;
  isOpen: boolean;
  onToggle: () => void;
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
  isOpen,
  onToggle,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onLogout,
  onSettings,
  isLoggedIn,
  userProfile,
  onProfileUpdated,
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
          className="fixed top-3 right-3 z-50 p-2.5 rounded-xl cursor-pointer shadow-lg backdrop-blur-md"
          style={{
            background: "var(--color-bg-secondary)",
            border: "1px solid var(--color-border-secondary)",
            color: "var(--color-text-primary)",
          }}
        >
          <Menu size={20} />
        </motion.button>
      )}
    </AnimatePresence>

    {/* ── Mobile backdrop overlay ────────────────────────────── */}
    <AnimatePresence>
      {isMobile && isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-40"
          style={{ background: "var(--color-overlay)" }}
          onClick={onToggle}
        />
      )}
    </AnimatePresence>

    {/* ── Sidebar panel ─────────────────────────────────────── */}
    <AnimatePresence>
      {(!isMobile || isOpen) && (
        <motion.aside
          key="sidebar-panel"
          initial={isMobile ? { x: "100%" } : false}
          animate={isMobile ? { x: 0 } : { width: isOpen ? 272 : 68 }}
          exit={isMobile ? { x: "100%" } : undefined}
          transition={
            isMobile
              ? { type: "spring", damping: 28, stiffness: 280 }
              : { duration: 0.25, ease: [0.16, 1, 0.3, 1] }
          }
          className={`flex flex-col h-dvh overflow-hidden shrink-0 ${
            isMobile ? "fixed top-0 right-0 z-50 w-72 max-w-[85vw] shadow-2xl" : "relative"
          }`}
          style={{
            background: "var(--color-bg-secondary)",
            borderLeft: isMobile ? "none" : "1px solid var(--color-border-primary)",
          }}
        >
      {/* ── Header ──────────────────────────────────────────── */}
      <div className="flex items-center gap-3 p-4 h-16">
        <button
          id="sidebar-toggle"
          onClick={isLoggedIn ? onToggle : undefined}
          disabled={!isLoggedIn}
          className={`p-2 rounded-lg transition-colors ${!isLoggedIn ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          style={{ color: "var(--color-text-primary)" }}
        >
          {isOpen ? (isMobile ? <X size={20} /> : <ChevronRight size={20} />) : <Menu size={20} />}
        </button>
        {isOpen && (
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
        )}
      </div>

      {/* ── New Chat Button ─────────────────────────────────── */}
      {isOpen && (
        <div className="px-3 mb-4">
          <motion.button
            id="new-chat-btn"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => { onNewChat(); if (isMobile) onToggle(); }}
            className="flex items-center gap-3 w-full p-3 rounded-xl transition-all group cursor-pointer"
            style={{
              border: "1px solid var(--color-border-secondary)",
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
      )}

      {/* ── Sessions List ───────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto px-3 space-y-1">
        {isOpen && (
          <>
            {sessions.length === 0 && (
              <p
                className="text-xs text-center mt-8 px-4"
                style={{ color: "var(--color-text-ghost)" }}
              >
                No conversations yet. Start a new chat!
              </p>
            )}
            {sessions.map((session) => (
              <div key={session.id} className="group relative">
                <motion.button
                  whileHover={{ x: 2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => { onSelectSession(session.id); if (isMobile) onToggle(); }}
                  className="flex items-center gap-3 w-full p-3 pr-10 rounded-xl transition-all text-left cursor-pointer"
                  style={
                    currentSessionId === session.id
                      ? {
                          background: "var(--color-active-bg)",
                          color: "var(--color-text-primary)",
                          border: "1px solid var(--color-border-primary)",
                        }
                      : {
                          color: "var(--color-text-tertiary)",
                          border: "1px solid transparent",
                        }
                  }
                >
                  <MessageSquare size={18} className="shrink-0" />
                  <span className="text-sm truncate font-medium flex-1">
                    {session.title || "Untitled Chat"}
                  </span>
                </motion.button>

                {/* Delete button — always visible on mobile (no hover), hover on desktop */}
                <motion.button
                  whileHover={{ scale: 1.15 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteConfirmId(session.id);
                  }}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-all cursor-pointer hover:!text-red-400 ${
                    isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  }`}
                  style={{ color: "var(--color-text-ghost)" }}
                >
                  <Trash2 size={14} />
                </motion.button>
              </div>
            ))}
          </>
        )}
      </div>

      {/* ── Footer / User Profile ───────────────────────────── */}
      <div
        className="p-3 space-y-2"
        style={{
          borderTop: "1px solid var(--color-border-primary)",
          paddingBottom: isMobile ? "calc(0.75rem + env(safe-area-inset-bottom, 16px))" : "0.75rem",
        }}
      >
        {/* Settings button */}
        <motion.button
          whileHover={{ x: 2 }}
          whileTap={{ scale: 0.98 }}
          onClick={onSettings}
          className={`flex items-center gap-3 w-full p-2.5 rounded-xl transition-all cursor-pointer hover:bg-white/5 ${
            !isOpen ? "justify-center p-2" : ""
          }`}
          style={{ color: "var(--color-text-muted)" }}
          title="Settings"
        >
          <img
            src="/icons8-setting.svg"
            alt="Settings"
            className="w-[20px] h-[20px]"
            style={{ filter: "var(--color-settings-icon-filter)" }}
          />
          {isOpen && <span className="text-sm font-medium">Settings</span>}
        </motion.button>

        {/* Logout button */}
        <motion.button
          whileHover={{ x: 2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => setShowLogoutConfirm(true)}
          className={`flex items-center gap-3 w-full p-2.5 rounded-xl transition-all cursor-pointer hover:bg-red-500/10 ${
            !isOpen ? "justify-center p-2" : ""
          }`}
          style={{ color: "var(--color-red-text)" }}
          title="Logout"
        >
          <LogOut size={18} />
          {isOpen && <span className="text-sm font-medium">Logout</span>}
        </motion.button>

        <div
          className={`flex items-center gap-3 w-full p-2 mt-2 rounded-xl ${
            !isOpen ? "justify-center p-2" : ""
          }`}
          style={{
            border: "1px solid var(--color-border-subtle)",
            background: "var(--color-surface-glass)",
          }}
        >
          {isLoggedIn && userProfile?.profile_url && !avatarError ? (
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center overflow-hidden shrink-0"
              style={{ border: "1px solid var(--color-border-secondary)" }}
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
          {isOpen && (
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
          )}
        </div>

        {isOpen && (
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
        )}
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
            className="w-[340px] rounded-2xl p-6 shadow-2xl"
            style={{
              border: "1px solid var(--color-border-secondary)",
              background: "var(--color-bg-elevated)",
            }}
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
            className="w-[340px] rounded-2xl p-6 shadow-2xl"
            style={{
              border: "1px solid var(--color-border-secondary)",
              background: "var(--color-bg-elevated)",
            }}
          >
            <div className="flex items-center gap-2 mb-1">
              <Trash2 size={18} style={{ color: "var(--color-red-text)" }} />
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
