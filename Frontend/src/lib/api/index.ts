/**
 * Unified API client barrel exporting all domain modules:
 *   - client.ts   (auth refresh + fetch wrapper)
 *   - auth.ts     (Google login, session profile, avatar, voice preference)
 *   - chat.ts     (streaming chat + feedback)
 *   - sessions.ts (session list, history, delete, PDF citations)
 *   - uploads.ts  (PDF ingestion upload)
 *   - audio.ts    (STT transcription + TTS synthesis)
 */

export { refreshToken, fetchWithAuthRefresh } from "./client";
export {
  signUpWithGoogle,
  logoutUser,
  getMe,
  uploadProfilePicture,
  updateUserVoice,
  type GoogleUser,
  type GoogleAuthResponse,
  type MeResponse,
  type VoicePreferenceResponse,
  type ProfilePictureResponse,
} from "./auth";
export {
  sendMessage,
  sendFeedback,
  type ChatResponse,
  type FeedbackResponse,
} from "./chat";
export {
  listSessions,
  getSessionHistory,
  deleteSession,
  getPdfPassage,
  type SessionSummary,
  type SessionHistoryMessage,
  type SessionHistoryResponse,
  type PdfPassage,
} from "./sessions";
export { uploadPdf, type UploadResponse } from "./uploads";
export { transcribeRecording, synthesizeSpeech } from "./audio";
