"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Topic inclusion preferences: whether to include/exclude specific topics from discovery feeds.
 *
 * This is distinct from topic subscriptions (follow/unfollow):
 * - Subscriptions: user wants notifications/curated content from these topics
 * - Inclusion: user wants to see/hide these topics from general discovery
 *
 * Persistence: browser localStorage, keyed per user session. Changes take effect
 * on the next feed request and are immediately visible in settings.
 */

export interface TopicInclusionPreferences {
  /** Topics explicitly included (whitelist mode) or empty if no whitelist is active */
  includeList: Set<string>;
  /** Topics explicitly excluded (blacklist mode) */
  excludeList: Set<string>;
  /** If true, use includeList (whitelist). If false, use excludeList (blacklist). */
  mode: "whitelist" | "blacklist";
  /** Last time preferences were synced with server or persisted */
  lastUpdated: string;
}

export interface TopicInclusionState {
  preferences: TopicInclusionPreferences;
  isLoading: boolean;
  error: string | null;

  /** Update inclusion mode (whitelist or blacklist) */
  setMode: (mode: "whitelist" | "blacklist") => void;

  /** Add a topic to the active list (include or exclude) */
  addTopic: (topic: string) => void;

  /** Remove a topic from the active list */
  removeTopic: (topic: string) => void;

  /** Clear all preferences and reset to default (blacklist mode, empty lists) */
  reset: () => void;

  /** Check if a topic is currently included in discovery */
  isTopicIncluded: (topic: string) => boolean;

  /** Get the list of excluded/included topics (depending on mode) */
  getActiveTopics: () => string[];

  /** Get topics that would be hidden in current mode */
  getHiddenTopics: () => string[];

  /** Update loading state (for syncing with server) */
  setLoading: (loading: boolean) => void;

  /** Update error state */
  setError: (error: string | null) => void;
}

const defaultPreferences: TopicInclusionPreferences = {
  includeList: new Set(),
  excludeList: new Set(),
  mode: "blacklist",
  lastUpdated: new Date().toISOString(),
};

export const useTopicInclusionStore = create<TopicInclusionState>()(
  persist(
    (set, get) => ({
      preferences: defaultPreferences,
      isLoading: false,
      error: null,

      setMode: (mode) => {
        set((state) => ({
          preferences: {
            ...state.preferences,
            mode,
            lastUpdated: new Date().toISOString(),
          },
        }));
      },

      addTopic: (topic) => {
        set((state) => {
          const mode = state.preferences.mode;
          const list = mode === "whitelist"
            ? new Set(state.preferences.includeList)
            : new Set(state.preferences.excludeList);

          list.add(topic);

          return {
            preferences: {
              ...state.preferences,
              [mode === "whitelist" ? "includeList" : "excludeList"]: list,
              lastUpdated: new Date().toISOString(),
            },
          };
        });
      },

      removeTopic: (topic) => {
        set((state) => {
          const mode = state.preferences.mode;
          const list = mode === "whitelist"
            ? new Set(state.preferences.includeList)
            : new Set(state.preferences.excludeList);

          list.delete(topic);

          return {
            preferences: {
              ...state.preferences,
              [mode === "whitelist" ? "includeList" : "excludeList"]: list,
              lastUpdated: new Date().toISOString(),
            },
          };
        });
      },

      reset: () => {
        set({
          preferences: {
            ...defaultPreferences,
            lastUpdated: new Date().toISOString(),
          },
        });
      },

      isTopicIncluded: (topic) => {
        const { preferences } = get();
        const { mode, includeList, excludeList } = preferences;

        if (mode === "whitelist") {
          return includeList.has(topic);
        } else {
          return !excludeList.has(topic);
        }
      },

      getActiveTopics: () => {
        const { preferences } = get();
        const { mode, includeList, excludeList } = preferences;
        return Array.from(mode === "whitelist" ? includeList : excludeList);
      },

      getHiddenTopics: () => {
        const { preferences } = get();
        const { mode, includeList, excludeList } = preferences;
        return Array.from(mode === "whitelist" ? excludeList : includeList);
      },

      setLoading: (loading) => set({ isLoading: loading }),

      setError: (error) => set({ error }),
    }),
    {
      name: "xconfess-topic-inclusion",
      // Custom serialization to handle Sets
      storage: {
        getItem: (name) => {
          if (typeof window === "undefined") return null;
          try {
            const item = localStorage.getItem(name);
            if (!item) return null;
            const parsed = JSON.parse(item);
            if (parsed.state?.preferences) {
              const prefs = parsed.state.preferences;
              prefs.includeList = new Set(prefs.includeList || []);
              prefs.excludeList = new Set(prefs.excludeList || []);
            }
            return parsed;
          } catch {
            return null;
          }
        },
        setItem: (name, value) => {
          if (typeof window === "undefined") return;
          try {
            const toStore = {
              ...value,
              state: {
                ...value.state,
                preferences: {
                  ...value.state.preferences,
                  includeList: Array.from(value.state.preferences.includeList),
                  excludeList: Array.from(value.state.preferences.excludeList),
                },
              },
            };
            localStorage.setItem(name, JSON.stringify(toStore));
          } catch {
            // Ignore storage errors
          }
        },
        removeItem: (name) => {
          if (typeof window === "undefined") return;
          try {
            localStorage.removeItem(name);
          } catch {
            // Ignore storage errors
          }
        },
      },
    }
  )
);
