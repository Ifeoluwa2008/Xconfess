"use client";

import { useCallback, useEffect, useState } from "react";

interface PublicTopicFacet {
  topic: string;
}

interface SearchRecoveryTopics {
  topics: string[];
  error: string | null;
  retry: () => void;
}

function isPublicTopicFacet(value: unknown): value is PublicTopicFacet {
  return (
    typeof value === "object" &&
    value !== null &&
    "topic" in value &&
    typeof value.topic === "string" &&
    value.topic.trim().length > 0
  );
}

export function useSearchRecoveryTopics(enabled: boolean): SearchRecoveryTopics {
  const [topics, setTopics] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setTopics([]);
      setError(null);
      return;
    }

    const controller = new AbortController();
    let active = true;

    const loadTopics = async () => {
      setError(null);
      try {
        const response = await fetch(
          "/api/confessions/search/discovery/facets",
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error("Unable to load public topic facets.");
        }

        const data: unknown = await response.json();
        if (!Array.isArray(data)) {
          throw new Error("Invalid public topic facets response.");
        }

        const nextTopics = data
          .filter(isPublicTopicFacet)
          .map((facet) => facet.topic.trim())
          .slice(0, 8);

        if (active) setTopics(nextTopics);
      } catch {
        if (controller.signal.aborted || !active) return;
        setTopics([]);
        setError("Topic suggestions could not be loaded.");
      }
    };

    void loadTopics();
    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, retryCount]);

  const retry = useCallback(() => {
    setRetryCount((current) => current + 1);
  }, []);

  return { topics, error, retry };
}
