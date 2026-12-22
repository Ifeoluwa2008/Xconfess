"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { useTopicInclusionPreferences } from "@/app/lib/hooks/useTopicInclusionPreferences";

/**
 * Settings panel for controlling which topics appear in discovery feeds.
 *
 * Users can switch between two modes:
 * - Blacklist (default): exclude specific topics, see everything else
 * - Whitelist: only see specific topics
 *
 * Changes take effect on the next feed request.
 */
export const TopicInclusionPanel: React.FC = () => {
  const {
    mode,
    activeTopics,
    hiddenTopics,
    setMode,
    addTopic,
    removeTopic,
    reset,
    isLoading,
    error,
  } = useTopicInclusionPreferences();

  const [inputValue, setInputValue] = useState("");

  const handleAddTopic = () => {
    const trimmed = inputValue.trim().toLowerCase();
    if (trimmed && !activeTopics.includes(trimmed)) {
      addTopic(trimmed);
      setInputValue("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddTopic();
    }
  };

  const toggleMode = (newMode: "whitelist" | "blacklist") => {
    if (mode !== newMode) {
      setMode(newMode);
    }
  };

  return (
    <section
      aria-label="Topic discovery preferences"
      className="space-y-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6"
    >
      {/* Header & Description */}
      <div>
        <h2 className="text-lg font-semibold text-[var(--foreground)]">
          Topic Discovery Preferences
        </h2>
        <p className="mt-2 text-sm text-[var(--secondary)]">
          Control which topics appear in your discovery feeds. Changes take effect
          on your next request. This is separate from topic subscriptions (follow/unfollow).
        </p>
      </div>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-400"
        >
          {error}
        </div>
      )}

      {/* Mode Selection */}
      <div className="space-y-3">
        <label className="block text-sm font-medium text-[var(--foreground)]">
          Discovery Mode
        </label>
        <div className="flex gap-3" role="tablist" aria-label="Discovery mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "blacklist"}
            onClick={() => toggleMode("blacklist")}
            disabled={isLoading}
            className={`flex-1 rounded-lg border-2 px-4 py-3 text-sm font-medium transition-colors ${
              mode === "blacklist"
                ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--secondary)] hover:border-[var(--primary)]/50"
            } ${isLoading ? "opacity-50" : ""}`}
          >
            <div className="text-left">
              <div className="font-semibold">Hide Specific Topics</div>
              <div className="text-xs opacity-75">
                See everything except topics you hide
              </div>
            </div>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "whitelist"}
            onClick={() => toggleMode("whitelist")}
            disabled={isLoading}
            className={`flex-1 rounded-lg border-2 px-4 py-3 text-sm font-medium transition-colors ${
              mode === "whitelist"
                ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--secondary)] hover:border-[var(--primary)]/50"
            } ${isLoading ? "opacity-50" : ""}`}
          >
            <div className="text-left">
              <div className="font-semibold">Show Only Selected Topics</div>
              <div className="text-xs opacity-75">
                See only topics you explicitly include
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Add Topic Input */}
      <div className="space-y-3">
        <label htmlFor="topic-input" className="block text-sm font-medium text-[var(--foreground)]">
          {mode === "blacklist" ? "Hide Topic" : "Show Topic"}
        </label>
        <div className="flex gap-2">
          <input
            id="topic-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value.toLowerCase())}
            onKeyDown={handleKeyDown}
            placeholder={`Enter topic name to ${mode === "blacklist" ? "hide" : "include"}`}
            disabled={isLoading}
            className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-sm placeholder:text-[var(--secondary)] focus:border-[var(--primary)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)] disabled:opacity-50"
          />
          <button
            type="button"
            onClick={handleAddTopic}
            disabled={isLoading || !inputValue.trim()}
            className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>

      {/* Active Topics List */}
      {activeTopics.length > 0 && (
        <div className="space-y-3">
          <label className="block text-sm font-medium text-[var(--foreground)]">
            {mode === "blacklist"
              ? `${activeTopics.length} hidden topic${activeTopics.length !== 1 ? "s" : ""}`
              : `${activeTopics.length} included topic${activeTopics.length !== 1 ? "s" : ""}`}
          </label>
          <div className="flex flex-wrap gap-2">
            {activeTopics.map((topic) => (
              <div
                key={topic}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-sm"
              >
                <span className="text-[var(--foreground)]">#{topic}</span>
                <button
                  type="button"
                  onClick={() => removeTopic(topic)}
                  disabled={isLoading}
                  aria-label={`Remove ${topic} from ${mode === "blacklist" ? "hidden" : "included"} topics`}
                  className="text-[var(--secondary)] hover:text-[var(--foreground)] disabled:opacity-50"
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hidden Topics Info (only in whitelist mode) */}
      {mode === "whitelist" && hiddenTopics.length > 0 && (
        <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">
          <strong>Note:</strong> {hiddenTopics.length} topic{hiddenTopics.length !== 1 ? "s" : ""} will be hidden in whitelist mode. Only selected topics above will appear in discovery.
        </div>
      )}

      {/* Reset Button */}
      {activeTopics.length > 0 && (
        <div className="pt-4 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={reset}
            disabled={isLoading}
            className="text-sm text-[var(--secondary)] underline hover:text-[var(--foreground)] disabled:opacity-50"
          >
            Clear all preferences and reset to default
          </button>
        </div>
      )}

      {/* Info Section */}
      <div className="rounded-lg bg-[var(--surface-muted)] p-4 text-sm text-[var(--secondary)]">
        <h3 className="font-semibold text-[var(--foreground)] mb-2">How it works</h3>
        <ul className="space-y-1 list-disc list-inside">
          <li>Your preferences are saved locally in your browser</li>
          <li>Changes apply to the next feed load</li>
          <li>Clearing browser data will reset these preferences</li>
          <li>Topic subscriptions (follow/unfollow) are separate and server-persisted</li>
        </ul>
      </div>
    </section>
  );
};
