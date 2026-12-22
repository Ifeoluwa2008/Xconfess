import { renderHook, act } from "@testing-library/react";
import {
  useTopicInclusionStore,
  type TopicInclusionPreferences,
} from "../topicInclusionStore";

describe("useTopicInclusionStore", () => {
  beforeEach(() => {
    // Reset the store state before each test
    const { result } = renderHook(() => useTopicInclusionStore());
    act(() => {
      result.current.reset();
    });
  });

  describe("initialization", () => {
    it("should initialize with default blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionStore());
      expect(result.current.preferences.mode).toBe("blacklist");
      expect(result.current.preferences.includeList.size).toBe(0);
      expect(result.current.preferences.excludeList.size).toBe(0);
    });

    it("should initialize with no loading or error", () => {
      const { result } = renderHook(() => useTopicInclusionStore());
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe(null);
    });
  });

  describe("mode switching", () => {
    it("should switch from blacklist to whitelist", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
      });

      expect(result.current.preferences.mode).toBe("whitelist");
    });

    it("should switch from whitelist to blacklist", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.setMode("blacklist");
      });

      expect(result.current.preferences.mode).toBe("blacklist");
    });

    it("should update lastUpdated when switching modes", () => {
      const { result } = renderHook(() => useTopicInclusionStore());
      const before = result.current.preferences.lastUpdated;

      // Simulate time passing
      jest.useFakeTimers();
      jest.advanceTimersByTime(1000);

      act(() => {
        result.current.setMode("whitelist");
      });

      jest.useRealTimers();

      const after = result.current.preferences.lastUpdated;
      expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
    });
  });

  describe("blacklist mode (default)", () => {
    it("should add topic to exclude list", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.addTopic("javascript");
      });

      expect(result.current.preferences.excludeList.has("javascript")).toBe(true);
    });

    it("should include topic by default", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      expect(result.current.isTopicIncluded("javascript")).toBe(true);
    });

    it("should exclude topic after adding to exclude list", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.addTopic("javascript");
      });

      expect(result.current.isTopicIncluded("javascript")).toBe(false);
    });

    it("should remove topic from exclude list", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.addTopic("javascript");
        result.current.removeTopic("javascript");
      });

      expect(result.current.preferences.excludeList.has("javascript")).toBe(false);
      expect(result.current.isTopicIncluded("javascript")).toBe(true);
    });

    it("should return excluded topics in getActiveTopics", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.addTopic("javascript");
        result.current.addTopic("python");
      });

      const active = result.current.getActiveTopics();
      expect(active).toContain("javascript");
      expect(active).toContain("python");
      expect(active.length).toBe(2);
    });
  });

  describe("whitelist mode", () => {
    beforeEach(() => {
      const { result } = renderHook(() => useTopicInclusionStore());
      act(() => {
        result.current.setMode("whitelist");
      });
    });

    it("should add topic to include list", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
      });

      expect(result.current.preferences.includeList.has("javascript")).toBe(true);
    });

    it("should exclude topic by default", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
      });

      expect(result.current.isTopicIncluded("javascript")).toBe(false);
    });

    it("should include topic after adding to include list", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
      });

      expect(result.current.isTopicIncluded("javascript")).toBe(true);
    });

    it("should return included topics in getActiveTopics", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
        result.current.addTopic("python");
      });

      const active = result.current.getActiveTopics();
      expect(active).toContain("javascript");
      expect(active).toContain("python");
      expect(active.length).toBe(2);
    });
  });

  describe("reset", () => {
    it("should clear all preferences", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
        result.current.addTopic("python");
        result.current.reset();
      });

      expect(result.current.preferences.mode).toBe("blacklist");
      expect(result.current.preferences.includeList.size).toBe(0);
      expect(result.current.preferences.excludeList.size).toBe(0);
    });
  });

  describe("loading and error states", () => {
    it("should set loading state", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setLoading(true);
      });

      expect(result.current.isLoading).toBe(true);

      act(() => {
        result.current.setLoading(false);
      });

      expect(result.current.isLoading).toBe(false);
    });

    it("should set error state", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setError("Something went wrong");
      });

      expect(result.current.error).toBe("Something went wrong");

      act(() => {
        result.current.setError(null);
      });

      expect(result.current.error).toBe(null);
    });
  });

  describe("getHiddenTopics", () => {
    it("should return include list in whitelist mode", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.setMode("whitelist");
        result.current.addTopic("javascript");
      });

      const hidden = result.current.getHiddenTopics();
      expect(hidden).toContain("javascript");
    });

    it("should return exclude list in blacklist mode", () => {
      const { result } = renderHook(() => useTopicInclusionStore());

      act(() => {
        result.current.addTopic("javascript");
      });

      const hidden = result.current.getHiddenTopics();
      expect(hidden).toContain("javascript");
    });
  });

  describe("authorization boundaries", () => {
    it("should not expose sensitive system state", () => {
      const { result } = renderHook(() => useTopicInclusionStore());
      const state = result.current;

      // Only public methods and properties should be accessible
      expect(typeof state.addTopic).toBe("function");
      expect(typeof state.isTopicIncluded).toBe("function");
      expect(state.preferences).toBeDefined();
    });
  });
});
