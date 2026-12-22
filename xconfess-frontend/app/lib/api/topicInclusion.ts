/**
 * Client-side API for topic inclusion preferences.
 *
 * Preferences are persisted in browser localStorage by default.
 * This module provides hooks for future server-side persistence if needed.
 *
 * All calls go through the /api proxy — never to the backend host directly.
 */
import { normalizeApiError, type ApiError } from "./errors";

const BASE = "/api/topic-inclusion";

export interface TopicInclusionPreferencesPayload {
  mode: "whitelist" | "blacklist";
  includedTopics?: string[];
  excludedTopics?: string[];
}

export type SyncResult =
  | { ok: true; data: TopicInclusionPreferencesPayload }
  | { ok: false; error: ApiError };

/**
 * Sync user's topic inclusion preferences to the server (optional).
 *
 * This allows persistent cross-device preferences. Currently not required
 * as preferences are stored locally, but can be used for account-level sync.
 */
export async function syncTopicInclusionPreferences(
  preferences: TopicInclusionPreferencesPayload,
  signal?: AbortSignal
): Promise<SyncResult> {
  try {
    const res = await fetch(`${BASE}/preferences`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(preferences),
      signal,
    });

    if (!res.ok) {
      return { ok: false, error: await normalizeApiError(res) };
    }

    const data: TopicInclusionPreferencesPayload = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: await normalizeApiError(err as Error) };
  }
}

/**
 * Retrieve user's topic inclusion preferences from the server (optional).
 *
 * Can be used to load server-persisted preferences on app start.
 */
export async function fetchTopicInclusionPreferences(
  signal?: AbortSignal
): Promise<SyncResult> {
  try {
    const res = await fetch(`${BASE}/preferences`, {
      method: "GET",
      credentials: "include",
      signal,
    });

    if (!res.ok) {
      return { ok: false, error: await normalizeApiError(res) };
    }

    const data: TopicInclusionPreferencesPayload = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: await normalizeApiError(err as Error) };
  }
}
