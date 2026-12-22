import { renderHook, act } from "@testing-library/react";
import { useTopicInclusionPreferences } from "../useTopicInclusionPreferences";

describe("useTopicInclusionPreferences", () => {
  beforeEach(() => {
    // Reset store state
    const { result } = renderHook(() => useTopicInclusionPreferences());
    act(() => {
      result.current.reset();
    });
  });

  describe("basic operations", () => {
    it("should return initial state", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      expect(result.current.mode).toBe("blacklist");
      expect(result.current.activeTopics).toEqual([]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe(null);
    });

    it("should toggle topic inclusion", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.toggleTopic("javascript");
      });

      expect(result.current.isTopicIncluded("javascript")).toBe(false);

      act(() => {
        result.current.toggleTopic("javascript");
      });

      expect(result.current.isTopicIncluded("javascript")).toBe(true);
    });

    it("should add topic", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.addTopic("javascript");
      });

      expect(result.current.activeTopics).toContain("javascript");
    });

    it("should remove topic", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.addTopic("javascript");
        result.current.removeTopic("javascript");
      });

      expect(result.current.activeTopics).not.toContain("javascript");
    });
  });

  describe("mode switching", () => {
    it("should switch to whitelist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
      });

      expect(result.current.mode).toBe("whitelist");
    });

    it("should switch to blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
        result.current.setMode("blacklist");
      });

      expect(result.current.mode).toBe("blacklist");
    });
  });

  describe("query parameter generation", () => {
    it("should return empty object when no topics in blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      const params = result.current.getInclusionQueryParams();
      expect(params).toEqual({});
    });

    it("should return excludedTopics param in blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.addTopic("javascript");
        result.current.addTopic("python");
      });

      const params = result.current.getInclusionQueryParams();
      expect(params.excludedTopics).toBeDefined();
      expect(params.excludedTopics?.split(",")).toContain("javascript");
      expect(params.excludedTopics?.split(",")).toContain("python");
    });

    it("should return includedTopics param in whitelist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
        result.current.addTopic("python");
      });

      const params = result.current.getInclusionQueryParams();
      expect(params.includedTopics).toBeDefined();
      expect(params.includedTopics?.split(",")).toContain("javascript");
      expect(params.includedTopics?.split(",")).toContain("python");
    });

    it("should return empty object in whitelist mode with no topics", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
      });

      const params = result.current.getInclusionQueryParams();
      expect(params).toEqual({});
    });
  });

  describe("state management", () => {
    it("should update loading state", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setLoading(true);
      });

      expect(result.current.isLoading).toBe(true);

      act(() => {
        result.current.setLoading(false);
      });

      expect(result.current.isLoading).toBe(false);
    });

    it("should update error state", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setError("Test error");
      });

      expect(result.current.error).toBe("Test error");

      act(() => {
        result.current.setError(null);
      });

      expect(result.current.error).toBe(null);
    });
  });

  describe("reset functionality", () => {
    it("should reset all preferences", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
        result.current.addTopic("python");
        result.current.reset();
      });

      expect(result.current.mode).toBe("blacklist");
      expect(result.current.activeTopics).toEqual([]);
    });
  });

  describe("hidden vs active topics", () => {
    it("should return hidden topics in blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.addTopic("javascript");
      });

      expect(result.current.hiddenTopics).toContain("javascript");
      expect(result.current.activeTopics).toContain("javascript");
    });

    it("should return hidden topics in whitelist mode", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
      });

      // In whitelist mode, the included list = active topics
      // The excluded list = hidden topics (but excluded list is empty)
      expect(result.current.activeTopics).toContain("javascript");
    });
  });

  describe("success path integration", () => {
    it("should complete a full workflow: add topics, switch modes, and query", () => {
      const { result } = renderHook(() => useTopicInclusionPreferences());

      // Initial state
      expect(result.current.mode).toBe("blacklist");

      // Add topics in blacklist mode
      act(() => {
        result.current.addTopic("javascript");
        result.current.addTopic("career");
      });

      expect(result.current.activeTopics.length).toBe(2);
      let params = result.current.getInclusionQueryParams();
      expect(params.excludedTopics).toBeDefined();

      // Switch to whitelist mode
      act(() => {
        result.current.setMode("whitelist");
      });

      expect(result.current.mode).toBe("whitelist");

      // Add topic in whitelist mode
      act(() => {
        result.current.addTopic("relationships");
      });

      expect(result.current.activeTopics).toContain("relationships");
      params = result.current.getInclusionQueryParams();
      expect(params.includedTopics).toBeDefined();

      // Reset
      act(() => {
        result.current.reset();
      });

      expect(result.current.mode).toBe("blacklist");
      expect(result.current.activeTopics.length).toBe(0);
    });
  });
});
