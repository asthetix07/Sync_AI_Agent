"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getMe } from "@/lib/api";
import HomeView from "@/components/chat/HomeView";
import SignupDialog from "@/components/modals/SignupDialog";

const LEGACY_AUTH_STORAGE_KEY = "sync_ai_google_auth_user";

export default function Page() {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [showLoginDialog, setShowLoginDialog] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  // ── Verify auth state on mount via httpOnly cookie ─────────
  useEffect(() => {
    // Scrub any legacy PII previously stored in localStorage
    try {
      window.localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }

    const controller = new AbortController();

    async function checkAuth() {
      try {
        const me = await getMe(controller.signal);
        if (controller.signal.aborted) return;

        if (me) {
          setIsLoggedIn(true);
          // Authenticated user — redirect to /chat
          router.replace("/chat");
          return;
        } else {
          setIsLoggedIn(false);
          setShowLoginDialog(false);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setIsLoggedIn(false);
        setShowLoginDialog(false);
      } finally {
        if (!controller.signal.aborted) {
          setIsCheckingAuth(false);
        }
      }
    }
    checkAuth();

    return () => controller.abort();
  }, [router]);

  // Show nothing while checking auth (prevents flash)
  if (isCheckingAuth) {
    return (
      <div className="flex h-screen items-center justify-center" style={{ background: 'var(--color-bg-primary)' }}>
        <div className="w-8 h-8 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--color-text-ghost)', borderTopColor: 'var(--color-text-secondary)' }} />
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden font-sans relative" style={{ background: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}>
      <div className="ambient-aurora" aria-hidden="true" />
      <main className="flex-1 flex flex-col relative overflow-hidden z-10">
        <HomeView
          onSend={() => {
            // Unauthenticated users can't send — prompt login
            setShowLoginDialog(true);
          }}
          isLoggedIn={isLoggedIn}
          heroActions={
            !isLoggedIn ? (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  onClick={() => setShowLoginDialog(true)}
                  className="px-5 py-2 md:px-6 md:py-2.5 rounded-full font-semibold shadow-lg transition-colors cursor-pointer text-sm md:text-base"
                  style={{ background: 'var(--login-btn-bg)', color: 'var(--login-btn-text)' }}
                >
                  Login to <span className="font-sync-ai font-bold">Sync AI</span>
                </button>
                <Link
                  href="/about"
                  className="px-4 py-2 md:px-5 md:py-2.5 rounded-full font-semibold shadow-lg transition-colors cursor-pointer text-sm md:text-base glass-pill hover:opacity-90"
                  style={{ color: 'var(--color-text-primary)' }}
                >
                  About <span className="font-sync-ai font-bold">Sync AI</span>
                </Link>
              </div>
            ) : undefined
          }
          bottomFooter={
            !isLoggedIn ? (
              <p
                className="text-[10px] md:text-xs text-center max-w-md mx-auto px-4 mt-2.5"
                style={{ color: 'var(--color-text-faint)' }}
              >
                Sync AI is Artificial Intelligence. By using it, you agree to our{" "}
                <Link href="/termsofservice" className="underline hover:opacity-80 transition-opacity" style={{ color: 'var(--color-text-tertiary)' }}>Terms</Link>
                {" & "}
                <Link href="/privacypolicy" className="underline hover:opacity-80 transition-opacity" style={{ color: 'var(--color-text-tertiary)' }}>Privacy Policy</Link>.
              </p>
            ) : undefined
          }
        />
      </main>

      <SignupDialog
        isOpen={showLoginDialog}
        onClose={() => setShowLoginDialog(false)}
        onSuccess={() => {
          setIsLoggedIn(true);
          setShowLoginDialog(false);
          // Use router.push instead of window.location.href to avoid
          // full page reload that can flash the signup modal
          router.push("/chat");
        }}
      />
    </div>
  );
}
