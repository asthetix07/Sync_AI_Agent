"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Sun,
  Moon,
  Camera,
  Upload,
  Check,
  AlertCircle,
  Loader2,
  Cpu,
  Sliders,
  User as UserIcon,
  Palette,
  CheckCircle,
  AlertTriangle,
  Volume2,
  Play,
} from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { uploadProfilePicture, updateUserVoice } from "@/lib/api";
import { playSynthesizedAudio, type AudioPlaybackHandle } from "@/lib/audio";
import { isSafeImageUrl } from "@/lib/url";
import MovingAudioWaves from "@/components/ui/MovingAudioWaves";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile?: {
    name: string | null;
    email: string;
    profile_url?: string | null;
    voice?: string;
  } | null;
  onProfileUpdated?: (newProfileUrl: string) => void;
  currentVoice?: string | null;
  onVoiceUpdated?: (newVoice: string) => void;
  // AI settings
  onAiSettingsChange?: (provider: "openrouter", model?: string) => void;
  currentProvider?: "openrouter" | null;
  currentModel?: string | null;
}

type TabType = "profile" | "general" | "model" | "voice";

const VOICE_OPTIONS = [
  { id: "nadine", label: "Nadine", isDefault: true },
  { id: "tabitha", label: "Tabitha" },
  { id: "bram", label: "Bram" },
  { id: "gareth", label: "Gareth" },
  { id: "noelle", label: "Noelle" },
  { id: "meredith", label: "Meredith" },
  { id: "sabrina", label: "Sabrina" },
  { id: "lucian", label: "Lucian" },
  { id: "weston", label: "Weston" },
  { id: "vincent", label: "Vincent" },
];

const AI_MODELS = [
  {
    id: "openrouter-gemma",
    provider: "openrouter" as const,
    model: "nvidia/nemotron-3.5-super-vl:free",
    name: "OpenRouter Gemma 4 26B",
    description: "Chat completions via OpenRouter (sole provider)",
    default: true,
  },
];

const EFFORT_LEVELS = [
  { id: "low" as const, label: "Low Effort", temperature: 0.3, description: "Fast, concise responses" },
  { id: "medium" as const, label: "Medium Effort", temperature: 0.7, description: "Balanced quality and speed" },
  { id: "high" as const, label: "High Effort", temperature: 1.0, description: "More creative, detailed responses" },
];

function resolveModelId(modelProp?: string | null): string {
  if (modelProp) {
    const match = AI_MODELS.find((m) => m.id === modelProp || m.model === modelProp);
    if (match) return match.id;
  }
  return AI_MODELS.find((m) => m.default)?.id ?? "openrouter-gemma";
}

export default function SettingsModal({
  isOpen,
  onClose,
  userProfile,
  onProfileUpdated,
  currentVoice,
  onVoiceUpdated,
  onAiSettingsChange,
  currentModel,
}: SettingsModalProps) {
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<TabType>("profile");

  // Profile picture state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI settings state
  const [modelOverride, setModelOverride] = useState<string | null>(null);
  const selectedModel = modelOverride ?? resolveModelId(currentModel);
  const [effortLevel, setEffortLevel] = useState<"low" | "medium" | "high">(() => {
    if (typeof window === "undefined") return "medium";
    try {
      const savedEffort = window.localStorage.getItem("sync_ai_effort");
      if (savedEffort) {
        const parsed = JSON.parse(savedEffort);
        if (parsed?.level === "low" || parsed?.level === "medium" || parsed?.level === "high") {
          return parsed.level;
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return "medium";
  });

  // Voice settings state
  const resolvedCurrentVoice = currentVoice || userProfile?.voice || "nadine";
  const [selectedVoice, setSelectedVoice] = useState<string>(resolvedCurrentVoice);
  const [isSavingVoice, setIsSavingVoice] = useState(false);
  const [voiceSaveError, setVoiceSaveError] = useState<string | null>(null);
  const [voiceSaveSuccess, setVoiceSaveSuccess] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<AudioPlaybackHandle | null>(null);

  const stopPreviewAudio = useCallback(() => {
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    previewAudioRef.current?.stop();
    previewAudioRef.current = null;
    setIsPreviewLoading(false);
    setIsPreviewPlaying(false);
  }, []);

  // Handle close with state reset
  const handleClose = useCallback(() => {
    stopPreviewAudio();
    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadError(null);
    setUploadSuccess(false);
    setVoiceSaveError(null);
    setVoiceSaveSuccess(false);
    onClose();
  }, [onClose, previewUrl, stopPreviewAudio]);

  // Clean up object URL and audio preview on unmount
  useEffect(() => {
    return () => {
      stopPreviewAudio();
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl, stopPreviewAudio]);

  // Sync voice selection when modal opens or saved voice changes
  useEffect(() => {
    if (isOpen) {
      setSelectedVoice(resolvedCurrentVoice);
      setVoiceSaveError(null);
      setVoiceSaveSuccess(false);
    }
  }, [isOpen, resolvedCurrentVoice]);

  // Handle ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleClose]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    setUploadSuccess(false);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setUploadError("Please select a valid image file.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Image size exceeds the 5MB limit.");
      return;
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(file);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setUploadError(null);
    setUploadSuccess(false);

    try {
      const res = await uploadProfilePicture(selectedFile);
      setUploadSuccess(true);
      setSelectedFile(null);
      if (onProfileUpdated) {
        onProfileUpdated(res.profile_url);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to upload photo";
      setUploadError(message);
    } finally {
      setIsUploading(false);
    }
  };

  const currentAvatarUrl = previewUrl || userProfile?.profile_url;

  useEffect(() => {
    setAvatarError(false);
  }, [currentAvatarUrl]);

  // Get the currently selected model config
  const selectedModelConfig = AI_MODELS.find((m) => m.id === selectedModel);
  const selectedProvider = selectedModelConfig?.provider ?? "openrouter";
  const selectedModelName = selectedModelConfig?.model ?? "";

  const handleSelectModel = (modelId: string) => {
    setModelOverride(modelId);
    const config = AI_MODELS.find((m) => m.id === modelId);
    if (config && onAiSettingsChange) {
      onAiSettingsChange(config.provider, config.model);
    }
  };

  const handleEffortChange = (level: "low" | "medium" | "high") => {
    setEffortLevel(level);
    // Effort maps to temperature; stored in localSettings for future use
    const levelConfig = EFFORT_LEVELS.find((l) => l.id === level);
    if (levelConfig) {
      try {
        window.localStorage.setItem(
          "sync_ai_effort",
          JSON.stringify({ level: levelConfig.id, temperature: levelConfig.temperature })
        );
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleSaveVoicePreference = async () => {
    setIsSavingVoice(true);
    setVoiceSaveError(null);
    setVoiceSaveSuccess(false);

    try {
      const res = await updateUserVoice(selectedVoice);
      setVoiceSaveSuccess(true);
      onVoiceUpdated?.(res.voice);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to save voice preference";
      setVoiceSaveError(message);
    } finally {
      setIsSavingVoice(false);
    }
  };

  const handlePreviewVoice = async () => {
    if (isPreviewLoading || isPreviewPlaying) {
      stopPreviewAudio();
      return;
    }

    setVoiceSaveError(null);
    setIsPreviewLoading(true);
    const controller = new AbortController();
    previewAbortRef.current = controller;

    try {
      const label = VOICE_OPTIONS.find((v) => v.id === selectedVoice)?.label ?? selectedVoice;
      const handle = await playSynthesizedAudio(
        `Hello! I am ${label}, your Sync AI assistant voice.`,
        {
          voice: selectedVoice,
          signal: controller.signal,
          onPlayStart: () => {
            setIsPreviewLoading(false);
            setIsPreviewPlaying(true);
          },
          onEnded: () => {
            setIsPreviewPlaying(false);
            previewAudioRef.current = null;
          },
          onError: (err) => {
            setIsPreviewPlaying(false);
            previewAudioRef.current = null;
            setVoiceSaveError(err.message);
          },
        }
      );
      previewAudioRef.current = handle;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setIsPreviewLoading(false);
      setIsPreviewPlaying(false);
      setVoiceSaveError(err instanceof Error ? err.message : "Failed to preview voice");
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
          style={{ background: "var(--color-overlay)" }}
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] rounded-2xl overflow-hidden flex flex-col relative glass-panel"
            style={{
              background: "var(--glass-drawer-bg)",
              borderColor: "var(--glass-border-vibrant)",
            }}
          >
            {/* ── Modal Header ───────────────────────────────── */}
            <div
              className="flex items-center justify-between px-6 py-4 border-b"
              style={{ borderColor: "var(--glass-border)" }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{
                    background: "var(--color-active-bg)",
                    border: "1px solid var(--color-border-primary)",
                  }}
                >
                  <img
                    src="/icons8-settings.svg"
                    alt="Settings"
                    className="w-4 h-4"
                    style={{ filter: "var(--color-settings-icon-filter)" }}
                  />
                </div>
                <div>
                  <h2
                    className="text-base font-semibold"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    Settings
                  </h2>
                </div>
              </div>

              <button
                onClick={handleClose}
                className="p-1 transition-opacity cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: "var(--color-text-tertiary)" }}
                aria-label="Close settings"
              >
                <X size={18} />
              </button>
            </div>

            {/* ── Modal Body with Sidebar Tabs ───────────────── */}
            <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
              {/* Navigation Tabs */}
              <div
                className="flex md:flex-col border-b md:border-b-0 md:border-r p-3 gap-1 shrink-0 overflow-x-auto md:w-48"
                style={{
                  borderColor: "var(--glass-border)",
                  background: "var(--glass-bg-subtle)",
                }}
              >
                <button
                  onClick={() => setActiveTab("profile")}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                    activeTab === "profile" ? "shadow-xs" : ""
                  }`}
                  style={
                    activeTab === "profile"
                      ? {
                          background: "var(--color-active-bg)",
                          color: "var(--color-text-primary)",
                          border: "1px solid var(--color-border-secondary)",
                        }
                      : {
                          color: "var(--color-text-tertiary)",
                          border: "1px solid transparent",
                        }
                  }
                >
                  <UserIcon size={15} />
                  <span>Profile Picture</span>
                </button>

                <button
                  onClick={() => setActiveTab("general")}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                    activeTab === "general" ? "shadow-xs" : ""
                  }`}
                  style={
                    activeTab === "general"
                      ? {
                          background: "var(--color-active-bg)",
                          color: "var(--color-text-primary)",
                          border: "1px solid var(--color-border-secondary)",
                        }
                      : {
                          color: "var(--color-text-tertiary)",
                          border: "1px solid transparent",
                        }
                  }
                >
                  <Palette size={15} />
                  <span>Theme & Display</span>
                </button>

                <button
                  onClick={() => setActiveTab("model")}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                    activeTab === "model" ? "shadow-xs" : ""
                  }`}
                  style={
                    activeTab === "model"
                      ? {
                          background: "var(--color-active-bg)",
                          color: "var(--color-text-primary)",
                          border: "1px solid var(--color-border-secondary)",
                        }
                      : {
                          color: "var(--color-text-tertiary)",
                          border: "1px solid transparent",
                        }
                  }
                >
                  <Cpu size={15} />
                  <span>AI Model & Effort</span>
                </button>

                <button
                  onClick={() => setActiveTab("voice")}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all text-left cursor-pointer ${
                    activeTab === "voice" ? "shadow-xs" : ""
                  }`}
                  style={
                    activeTab === "voice"
                      ? {
                          background: "var(--color-active-bg)",
                          color: "var(--color-text-primary)",
                          border: "1px solid var(--color-border-secondary)",
                        }
                      : {
                          color: "var(--color-text-tertiary)",
                          border: "1px solid transparent",
                        }
                  }
                >
                  <Volume2 size={15} />
                  <span>Voice & Audio</span>
                </button>
              </div>

              {/* Tab Content Area */}
              <div className="flex-1 p-6 overflow-y-auto space-y-6">
                {/* ── TAB 1: PROFILE PICTURE CHANGE ───────────── */}
                {activeTab === "profile" && (
                  <div className="space-y-6">
                    <div>
                      <h3
                        className="text-sm font-semibold"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        Profile Picture
                      </h3>
                    </div>

                    {/* Avatar Display & Action */}
                    <div
                      className="p-5 rounded-2xl flex flex-col sm:flex-row items-center gap-5 glass-pill"
                    >
                      <div className="relative group">
                        <div
                          className="w-24 h-24 rounded-full overflow-hidden flex items-center justify-center shadow-lg"
                          style={{
                            border: "3px solid var(--color-border-secondary)",
                            background: "var(--color-active-bg)",
                          }}
                        >
                          {isSafeImageUrl(currentAvatarUrl, { allowBlob: true }) && !avatarError ? (
                            <img
                              src={currentAvatarUrl}
                              alt="Avatar Preview"
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                              onError={() => setAvatarError(true)}
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
                              <UserIcon size={36} className="text-white/80" />
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="absolute bottom-0 right-0 p-2 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-md cursor-pointer transition-transform hover:scale-105"
                          title="Choose photo"
                        >
                          <Camera size={14} />
                        </button>
                      </div>

                      <div className="flex-1 text-center sm:text-left space-y-2">
                        <div>
                          <p
                            className="text-sm font-medium"
                            style={{ color: "var(--color-text-primary)" }}
                          >
                            {userProfile?.name || "Account User"}
                          </p>
                          <p
                            className="text-xs"
                            style={{ color: "var(--color-text-faint)" }}
                          >
                            {userProfile?.email || "Signed in"}
                          </p>
                        </div>

                        <input
                          type="file"
                          ref={fileInputRef}
                          onChange={handleFileChange}
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                        />

                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
                            style={{
                              background: "var(--color-hover-bg-strong)",
                              border: "1px solid var(--color-border-secondary)",
                              color: "var(--color-text-secondary)",
                            }}
                          >
                            <Upload size={13} />
                            <span>Select Photo</span>
                          </button>

                          {selectedFile && (
                            <button
                              type="button"
                              onClick={handleUpload}
                              disabled={isUploading}
                              className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all cursor-pointer flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                            >
                              {isUploading ? (
                                <>
                                  <Loader2 size={13} className="animate-spin" />
                                  <span>Uploading...</span>
                                </>
                              ) : (
                                <>
                                  <Check size={13} />
                                  <span>Publish Photo</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Status Messages */}
                    {uploadSuccess && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-xl flex items-center gap-2.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
                      >
                        <Check size={15} className="shrink-0" />
                        <span>Profile picture updated successfully!</span>
                      </motion.div>
                    )}

                    {uploadError && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-xl flex items-start gap-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/20"
                      >
                        <AlertCircle size={15} className="shrink-0 mt-0.5" />
                        <p className="font-medium">{uploadError}</p>
                      </motion.div>
                    )}
                  </div>
                )}

                {/* ── TAB 2: THEME CHANGE ─────────────────────── */}
                {activeTab === "general" && (
                  <div className="space-y-6">
                    <div>
                      <h3
                        className="text-sm font-semibold"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        Theme & Display
                      </h3>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      {/* Dark Theme Card */}
                      <button
                        type="button"
                        onClick={() => setTheme("dark")}
                        className="p-5 rounded-2xl flex flex-col items-center gap-3 transition-all cursor-pointer text-center relative"
                        style={{
                          background: theme === "dark" ? "var(--color-active-bg)" : "var(--color-bg-tertiary)",
                          border: `2px solid ${
                            theme === "dark"
                              ? "var(--color-accent)"
                              : "var(--color-border-primary)"
                          }`,
                        }}
                      >
                        {theme === "dark" && (
                          <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-indigo-500 shadow-xs" />
                        )}
                        <div
                          className="w-12 h-12 rounded-xl flex items-center justify-center bg-black/40 border border-white/10"
                          style={{ color: "#a5b4fc" }}
                        >
                          <Moon size={22} />
                        </div>
                        <p
                          className="text-xs font-semibold"
                          style={{ color: "var(--color-text-primary)" }}
                        >
                          Dark Mode
                        </p>
                      </button>

                      {/* Light Theme Card */}
                      <button
                        type="button"
                        onClick={() => setTheme("light")}
                        className="p-5 rounded-2xl flex flex-col items-center gap-3 transition-all cursor-pointer text-center relative"
                        style={{
                          background: theme === "light" ? "var(--color-active-bg)" : "var(--color-bg-tertiary)",
                          border: `2px solid ${
                            theme === "light"
                              ? "var(--color-accent)"
                              : "var(--color-border-primary)"
                          }`,
                        }}
                      >
                        {theme === "light" && (
                          <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-indigo-500 shadow-xs" />
                        )}
                        <div
                          className="w-12 h-12 rounded-xl flex items-center justify-center bg-amber-500/10 border border-amber-500/20 text-amber-500"
                        >
                          <Sun size={22} />
                        </div>
                        <p
                          className="text-xs font-semibold"
                          style={{ color: "var(--color-text-primary)" }}
                        >
                          Light Mode
                        </p>
                      </button>
                    </div>
                  </div>
                )}

                {/* ── TAB 3: AI MODEL & EFFORT LEVEL (FUNCTIONAL) */}
                {activeTab === "model" && (
                  <div className="space-y-6">
                    <div>
                      <h3
                        className="text-sm font-semibold"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        AI Model & Effort
                      </h3>
                      <p
                        className="text-xs"
                        style={{ color: "var(--color-text-faint)" }}
                      >
                        Changes apply to new conversations immediately.
                      </p>
                    </div>

                    {/* Model Selection */}
                    <div className="space-y-3">
                      <label
                        className="text-xs font-medium flex items-center gap-2"
                        style={{ color: "var(--color-text-secondary)" }}
                      >
                        <Cpu size={14} />
                        <span>Model Provider</span>
                      </label>

                      <div className="space-y-2">
                        {AI_MODELS.map((model) => {
                          const isSelected = selectedModel === model.id;
                          return (
                            <div
                              key={model.id}
                              onClick={() => handleSelectModel(model.id)}
                              className="p-3 rounded-xl flex items-center justify-between transition-all cursor-pointer group"
                              style={{
                                background:
                                  isSelected
                                    ? "var(--color-active-bg)"
                                    : "var(--color-bg-tertiary)",
                                border:
                                  isSelected
                                    ? "1px solid var(--color-accent)"
                                    : "1px solid var(--color-border-primary)",
                              }}
                            >
                              <div className="flex items-center gap-3">
                                <div
                                  className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                                    isSelected
                                      ? "border-indigo-500 bg-indigo-500/20"
                                      : "border-white/20"
                                  }`}
                                >
                                  {isSelected && (
                                    <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                                  )}
                                </div>
                                <div className="flex-1">
                                  <span
                                    className="text-xs font-medium"
                                    style={{ color: "var(--color-text-primary)" }}
                                  >
                                    {model.name}
                                  </span>
                                  <p
                                    className="text-[10px]"
                                    style={{ color: "var(--color-text-faint)" }}
                                  >
                                    {model.description}
                                  </p>
                                </div>
                                {model.default && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                    Default
                                  </span>
                                )}
                                {isSelected && (
                                  <CheckCircle size={14} style={{ color: "var(--color-accent)" }} />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Effort Level (Temperature) */}
                    <div className="space-y-3 pt-4 border-t pt-4">
                      <div
                        className="flex items-center justify-between"
                        style={{ borderColor: "var(--color-border-primary)" }}
                      >
                        <label
                          className="text-xs font-medium flex items-center gap-2"
                          style={{ color: "var(--color-text-secondary)" }}
                        >
                          <Sliders size={14} />
                          <span>Effort Level (Temperature)</span>
                        </label>
                        <span
                          className="text-xs font-medium"
                          style={{ color: "var(--color-text-primary)" }}
                        >
                          {EFFORT_LEVELS.find((l) => l.id === effortLevel)?.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {EFFORT_LEVELS.map((level) => {
                          const isSelected = effortLevel === level.id;
                          return (
                            <button
                              key={level.id}
                              type="button"
                              onClick={() => handleEffortChange(level.id)}
                              className="p-3 rounded-xl flex flex-col items-center justify-center text-center transition-all cursor-pointer"
                              style={{
                                background:
                                  isSelected
                                    ? "var(--color-active-bg)"
                                    : "var(--color-bg-tertiary)",
                                border:
                                  isSelected
                                    ? "1px solid var(--color-accent)"
                                    : "1px solid var(--color-border-primary)",
                              }}
                            >
                              <span
                                className="text-xs font-medium"
                                style={{ color: "var(--color-text-primary)" }}
                              >
                                {level.label}
                              </span>
                              <span
                                className="text-[10px]"
                                style={{ color: "var(--color-text-faint)" }}
                              >
                                temp {level.temperature}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Confirmation indicator */}
                    {selectedProvider && (
                      <div className="p-3 rounded-xl flex items-center gap-2.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
                        <CheckCircle size={14} className="shrink-0" />
                        <span>
                          AI settings saved:{" "}
                          <span className="font-semibold">
                            OpenRouter — {selectedModelName}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* ── TAB 4: VOICE & AUDIO PREFERENCE ─────────── */}
                {activeTab === "voice" && (
                  <div className="space-y-5">
                    <div>
                      <h3
                        className="text-sm font-semibold"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        Assistant Voice
                      </h3>
                      <p
                        className="text-xs mt-0.5"
                        style={{ color: "var(--color-text-faint)" }}
                      >
                        Choose the voice used when playing back responses. Saved globally to your account.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {VOICE_OPTIONS.map((voice) => {
                        const isSelected = selectedVoice === voice.id;
                        const isSaved = resolvedCurrentVoice === voice.id;
                        return (
                          <button
                            key={voice.id}
                            type="button"
                            onClick={() => {
                              setSelectedVoice(voice.id);
                              setVoiceSaveSuccess(false);
                              setVoiceSaveError(null);
                            }}
                            className="p-3 rounded-xl flex items-center justify-between transition-all cursor-pointer text-left"
                            style={{
                              background: isSelected
                                ? "var(--color-active-bg)"
                                : "var(--color-bg-tertiary)",
                              border: isSelected
                                ? "1px solid var(--color-accent)"
                                : "1px solid var(--color-border-primary)",
                            }}
                          >
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                                  isSelected
                                    ? "border-indigo-500 bg-indigo-500/20"
                                    : "border-white/20"
                                }`}
                              >
                                {isSelected && (
                                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                                )}
                              </div>
                              <span
                                className="text-xs font-medium"
                                style={{ color: "var(--color-text-primary)" }}
                              >
                                {voice.label}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {voice.isDefault && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                  Default
                                </span>
                              )}
                              {isSaved && (
                                <CheckCircle size={13} style={{ color: "var(--color-accent)" }} />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Preview & Save Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handlePreviewVoice}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
                        style={{
                          background: "var(--color-hover-bg-strong)",
                          border: "1px solid var(--color-border-secondary)",
                          color: "var(--color-text-secondary)",
                        }}
                      >
                        {isPreviewLoading ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>Loading preview...</span>
                          </>
                        ) : isPreviewPlaying ? (
                          <>
                            <MovingAudioWaves size="sm" />
                            <span>Stop preview</span>
                          </>
                        ) : (
                          <>
                            <Play size={12} />
                            <span>Preview Voice</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveVoicePreference}
                        disabled={isSavingVoice || selectedVoice === resolvedCurrentVoice}
                        className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all cursor-pointer flex items-center gap-1.5 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {isSavingVoice ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <>
                            <Check size={13} />
                            <span>Save Preference</span>
                          </>
                        )}
                      </button>
                    </div>

                    {voiceSaveSuccess && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-xl flex items-center gap-2.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
                      >
                        <Check size={15} className="shrink-0" />
                        <span>
                          Voice preference saved globally:{" "}
                          <span className="font-semibold capitalize">{selectedVoice}</span>
                        </span>
                      </motion.div>
                    )}

                    {voiceSaveError && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-xl flex items-start gap-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/20"
                      >
                        <AlertCircle size={15} className="shrink-0 mt-0.5" />
                        <p className="font-medium">{voiceSaveError}</p>
                      </motion.div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ── Modal Footer ───────────────────────────────── */}
            <div
              className="flex items-center justify-end px-6 py-3.5 border-t gap-2"
              style={{
                borderColor: "var(--glass-border)",
                background: "var(--glass-bg-subtle)",
              }}
            >
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer"
                style={{
                  background: "var(--color-hover-bg)",
                  color: "var(--color-text-secondary)",
                  border: "1px solid var(--color-border-secondary)",
                }}
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
