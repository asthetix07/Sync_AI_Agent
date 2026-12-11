import { z } from "zod";
import { fetchWithAuthRefresh, refreshToken } from "./client";

const GoogleUserSchema = z.object({
  name: z.string().nullable(),
  email: z.string().email(),
  profile_url: z.string().nullable(),
  voice: z.string().optional(),
});

const GoogleAuthResponseSchema = z.object({
  status: z.literal("success"),
  user: GoogleUserSchema,
});

const MeResponseSchema = z.object({
  email: z.string().email(),
  name: z.string().nullable(),
  profile_url: z.string().nullable().optional(),
  voice: z.string().optional(),
  chat_model: z.string().optional(),
  tts_voices: z.array(z.string()).optional(),
});

const VoicePreferenceResponseSchema = z.object({
  status: z.string(),
  voice: z.string(),
});

const ProfilePictureResponseSchema = z.object({
  status: z.string(),
  profile_url: z.string(),
});

export type GoogleUser = z.infer<typeof GoogleUserSchema>;
export type GoogleAuthResponse = z.infer<typeof GoogleAuthResponseSchema>;
export type MeResponse = z.infer<typeof MeResponseSchema>;
export type VoicePreferenceResponse = z.infer<typeof VoicePreferenceResponseSchema>;
export type ProfilePictureResponse = z.infer<typeof ProfilePictureResponseSchema>;

/** Verify a Google id_token via the Next.js API proxy. */
export async function signUpWithGoogle(
  credential: string,
  state: string,
  signal?: AbortSignal
): Promise<GoogleAuthResponse> {
  const res = await fetch("/api/auth/google", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential, state }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Authentication failed (${res.status})`);
  }
  return GoogleAuthResponseSchema.parse(await res.json());
}

/** Log the user out by clearing the httpOnly auth cookies. */
export async function logoutUser(signal?: AbortSignal): Promise<void> {
  const res = await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "include",
    signal,
  });
  if (!res.ok) {
    throw new Error(`Logout failed (${res.status})`);
  }
}

/**
 * Fetch the authenticated user profile, attempting a silent refresh on 401.
 * Returns null when genuinely unauthenticated; throws on server/network errors.
 */
export async function getMe(signal?: AbortSignal): Promise<MeResponse | null> {
  const res = await fetch("/api/auth/me", {
    method: "GET",
    credentials: "include",
    signal,
  });

  if (res.ok) {
    return MeResponseSchema.parse(await res.json());
  }

  if (res.status === 401) {
    const refreshed = await refreshToken();
    if (refreshed) {
      const retryRes = await fetch("/api/auth/me", {
        method: "GET",
        credentials: "include",
        signal,
      });
      if (retryRes.ok) {
        return MeResponseSchema.parse(await retryRes.json());
      }
    }
    return null;
  }

  throw new Error(`Auth check returned status ${res.status}`);
}

/** Upload a new user profile picture (stored via Cloudinary + PostgreSQL). */
export async function uploadProfilePicture(
  file: File,
  signal?: AbortSignal
): Promise<ProfilePictureResponse> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetchWithAuthRefresh("/api/auth/profile-picture", {
    method: "POST",
    body: formData,
    signal,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Upload failed (${res.status})`);
  }

  return ProfilePictureResponseSchema.parse(await res.json());
}

/** Save the user's preferred TTS voice globally in PostgreSQL. */
export async function updateUserVoice(
  voice: string,
  signal?: AbortSignal
): Promise<VoicePreferenceResponse> {
  const res = await fetchWithAuthRefresh("/api/auth/preferences", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice }),
    signal,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Failed to save voice (${res.status})`);
  }

  return VoicePreferenceResponseSchema.parse(await res.json());
}
