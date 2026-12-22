"use client";

import { useCallback } from "react";
import { useTopicInclusionStore } from "@/app/lib/store/topicInclusionStore";

/**
 * Hook to interact with topic inclusion preferences.
 *
 * Example:
 *   const { isIncluded, toggleTopic, mode, setMode } = useTopicInclusionPreferences();
 *   if (isIncluded("javascript")) { // topic is in discovery feed }
 *   toggleTopic("javascript"); // add/remove from active list
 *   setMode("whitelist"); // switch to include-only mode
 */
export function useTopicInclusionPreferences() {
  const store = useTopicInclusionStore();

  const toggleTopic = useCallback(
    (topic: string) => {
      if (store.isTopicIncluded(topic)) {
        store.removeTopic(topic);
      } else {
        store.addTopic(topic);
      }
    },
    [store]
  );

  const getInclusionQueryParams = useCallback(() => {
    const { mode, includeList, excludeList } = store.preferences;

    if (mode === "whitelist") {
      const topics = Array.from(includeList);
      return topics.length > 0
        ? { includedTopics: topics.join(",") }
        : {};
    } else {
      const topics = Array.from(excludeList);
      return topics.length > 0
        ? { excludedTopics: topics.join(",") }
        : {};
    }
  }, [store.preferences]);

  return {
    // Current preferences
    mode: store.preferences.mode,
    activeTopics: store.getActiveTopics(),
    hiddenTopics: store.getHiddenTopics(),
    lastUpdated: store.preferences.lastUpdated,

    // Preference modifiers
    setMode: store.setMode,
    addTopic: store.addTopic,
    removeTopic: store.removeTopic,
    toggleTopic,
    reset: store.reset,

    // Queries
    isTopicIncluded: store.isTopicIncluded,

    // For API integration
    getInclusionQueryParams,

    // State
    isLoading: store.isLoading,
    error: store.error,
    setLoading: store.setLoading,
    setError: store.setError,
  };
}
