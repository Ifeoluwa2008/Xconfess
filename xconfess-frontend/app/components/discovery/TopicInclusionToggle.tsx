"use client";

import React from "react";
import { Eye, EyeOff } from "lucide-react";
import { useTopicInclusionPreferences } from "@/app/lib/hooks/useTopicInclusionPreferences";

interface TopicInclusionToggleProps {
  /** Topic name (e.g., "javascript", "career") */
  topic: string;
  /** Optional CSS class for the button */
  className?: string;
  /** Show text label or icon only */
  showLabel?: boolean;
}

/**
 * Compact toggle button for including/excluding a topic from discovery.
 *
 * Shows whether the topic is currently included and allows quick toggling
 * without leaving the discovery page.
 *
 * Example:
 *   <TopicInclusionToggle topic="javascript" />
 */
export const TopicInclusionToggle: React.FC<TopicInclusionToggleProps> = ({
  topic,
  className = "",
  showLabel = false,
}) => {
  const { isTopicIncluded, toggleTopic, mode } = useTopicInclusionPreferences();

  const included = isTopicIncluded(topic);
  const Icon = included ? Eye : EyeOff;

  const tooltipText = (() => {
    if (mode === "blacklist") {
      return included
        ? `Stop hiding #${topic} (will show in discovery)`
        : `Hide #${topic} from discovery`;
    } else {
      return included
        ? `Stop showing #${topic} in discovery`
        : `Include #${topic} in discovery`;
    }
  })();

  return (
    <button
      type="button"
      onClick={() => toggleTopic(topic)}
      title={tooltipText}
      aria-label={tooltipText}
      className={`inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium transition-colors ${
        included
          ? "bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-strong)]"
          : "bg-[var(--surface-muted)] text-[var(--secondary)] hover:bg-[var(--surface)]"
      } hover:border-[var(--primary)]/50 ${className}`}
    >
      <Icon size={14} />
      {showLabel && (included ? "Show" : "Hide")}
    </button>
  );
};
