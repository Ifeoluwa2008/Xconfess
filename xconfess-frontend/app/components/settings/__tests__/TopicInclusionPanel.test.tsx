/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { TopicInclusionPanel } from "../TopicInclusionPanel";
import { useTopicInclusionPreferences } from "@/app/lib/hooks/useTopicInclusionPreferences";

jest.mock("@/app/lib/hooks/useTopicInclusionPreferences");

const mockUseTopicInclusionPreferences =
  useTopicInclusionPreferences as jest.MockedFunction<
    typeof useTopicInclusionPreferences
  >;

describe("TopicInclusionPanel", () => {
  const createMockHook = (overrides = {}) => ({
    mode: "blacklist" as const,
    activeTopics: [],
    hiddenTopics: [],
    lastUpdated: new Date().toISOString(),
    setMode: jest.fn(),
    addTopic: jest.fn(),
    removeTopic: jest.fn(),
    toggleTopic: jest.fn(),
    reset: jest.fn(),
    isTopicIncluded: jest.fn((topic) => true),
    getInclusionQueryParams: jest.fn(() => ({})),
    isLoading: false,
    error: null,
    setLoading: jest.fn(),
    setError: jest.fn(),
    ...overrides,
  });

  beforeEach(() => {
    mockUseTopicInclusionPreferences.mockReturnValue(createMockHook());
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("rendering", () => {
    it("should render the panel with header and description", () => {
      render(<TopicInclusionPanel />);

      expect(
        screen.getByText("Topic Discovery Preferences")
      ).toBeInTheDocument();
      expect(
        screen.getByText(/Control which topics appear in your discovery feeds/i)
      ).toBeInTheDocument();
    });

    it("should render mode selection buttons", () => {
      render(<TopicInclusionPanel />);

      expect(screen.getByRole("tab", { name: /Hide Specific Topics/i })).toBeInTheDocument();
      expect(
        screen.getByRole("tab", { name: /Show Only Selected Topics/i })
      ).toBeInTheDocument();
    });

    it("should render topic input field", () => {
      render(<TopicInclusionPanel />);

      expect(
        screen.getByPlaceholderText(/Enter topic name to hide/i)
      ).toBeInTheDocument();
    });

    it("should render add button", () => {
      render(<TopicInclusionPanel />);

      expect(screen.getByRole("button", { name: /Add/i })).toBeInTheDocument();
    });
  });

  describe("mode switching", () => {
    it("should highlight blacklist mode by default", () => {
      render(<TopicInclusionPanel />);

      const blacklistBtn = screen.getByRole("tab", {
        name: /Hide Specific Topics/i,
      });
      expect(blacklistBtn).toHaveClass("bg-[var(--primary)]");
    });

    it("should call setMode when switching to whitelist", async () => {
      const mockSetMode = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ setMode: mockSetMode })
      );

      render(<TopicInclusionPanel />);

      const whitelistBtn = screen.getByRole("tab", {
        name: /Show Only Selected Topics/i,
      });
      fireEvent.click(whitelistBtn);

      expect(mockSetMode).toHaveBeenCalledWith("whitelist");
    });

    it("should update placeholder text when switching modes", () => {
      const { rerender } = render(<TopicInclusionPanel />);

      expect(
        screen.getByPlaceholderText(/Enter topic name to hide/i)
      ).toBeInTheDocument();

      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ mode: "whitelist" })
      );

      rerender(<TopicInclusionPanel />);

      expect(
        screen.getByPlaceholderText(/Enter topic name to include/i)
      ).toBeInTheDocument();
    });
  });

  describe("adding topics", () => {
    it("should call addTopic when clicking Add button", async () => {
      const mockAddTopic = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ addTopic: mockAddTopic })
      );

      render(<TopicInclusionPanel />);

      const input = screen.getByPlaceholderText(/Enter topic name/i);
      fireEvent.change(input, { target: { value: "javascript" } });

      const addBtn = screen.getByRole("button", { name: /Add/i });
      fireEvent.click(addBtn);

      expect(mockAddTopic).toHaveBeenCalledWith("javascript");
    });

    it("should call addTopic when pressing Enter", async () => {
      const mockAddTopic = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ addTopic: mockAddTopic })
      );

      render(<TopicInclusionPanel />);

      const input = screen.getByPlaceholderText(/Enter topic name/i);
      fireEvent.change(input, { target: { value: "python" } });
      fireEvent.keyDown(input, { key: "Enter" });

      expect(mockAddTopic).toHaveBeenCalledWith("python");
    });

    it("should disable Add button when input is empty", () => {
      render(<TopicInclusionPanel />);

      const addBtn = screen.getByRole("button", { name: /Add/i });
      expect(addBtn).toBeDisabled();
    });

    it("should clear input after adding topic", () => {
      render(<TopicInclusionPanel />);

      const input = screen.getByPlaceholderText(/Enter topic name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "javascript" } });
      fireEvent.click(screen.getByRole("button", { name: /Add/i }));

      expect(input.value).toBe("");
    });
  });

  describe("displaying active topics", () => {
    it("should display active topics", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          activeTopics: ["javascript", "python"],
        })
      );

      render(<TopicInclusionPanel />);

      expect(screen.getByText("#javascript")).toBeInTheDocument();
      expect(screen.getByText("#python")).toBeInTheDocument();
    });

    it("should show topic count in label", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          activeTopics: ["javascript", "python"],
        })
      );

      render(<TopicInclusionPanel />);

      expect(screen.getByText("2 hidden topics")).toBeInTheDocument();
    });

    it("should call removeTopic when removing a topic", () => {
      const mockRemoveTopic = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          activeTopics: ["javascript"],
          removeTopic: mockRemoveTopic,
        })
      );

      render(<TopicInclusionPanel />);

      const removeBtn = screen.getByRole("button", {
        name: /Remove javascript/i,
      });
      fireEvent.click(removeBtn);

      expect(mockRemoveTopic).toHaveBeenCalledWith("javascript");
    });
  });

  describe("reset functionality", () => {
    it("should not show reset button when no topics", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ activeTopics: [] })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.queryByText(/Clear all preferences/i)
      ).not.toBeInTheDocument();
    });

    it("should show reset button when topics exist", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ activeTopics: ["javascript"] })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.getByText(/Clear all preferences and reset to default/i)
      ).toBeInTheDocument();
    });

    it("should call reset when clicking reset button", () => {
      const mockReset = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          activeTopics: ["javascript"],
          reset: mockReset,
        })
      );

      render(<TopicInclusionPanel />);

      const resetBtn = screen.getByRole("button", {
        name: /Clear all preferences/i,
      });
      fireEvent.click(resetBtn);

      expect(mockReset).toHaveBeenCalled();
    });
  });

  describe("error handling", () => {
    it("should display error message when error exists", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ error: "Failed to sync preferences" })
      );

      render(<TopicInclusionPanel />);

      expect(screen.getByRole("alert")).toHaveTextContent(
        "Failed to sync preferences"
      );
    });

    it("should not display error when error is null", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ error: null })
      );

      render(<TopicInclusionPanel />);

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("loading state", () => {
    it("should disable mode buttons when loading", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ isLoading: true })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.getByRole("tab", { name: /Hide Specific Topics/i })
      ).toBeDisabled();
      expect(
        screen.getByRole("tab", { name: /Show Only Selected Topics/i })
      ).toBeDisabled();
    });

    it("should disable input and button when loading", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({ isLoading: true })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.getByPlaceholderText(/Enter topic name/i)
      ).toBeDisabled();
      expect(screen.getByRole("button", { name: /Add/i })).toBeDisabled();
    });
  });

  describe("whitelist mode info", () => {
    it("should show info message in whitelist mode with hidden topics", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "whitelist",
          activeTopics: ["javascript"],
          hiddenTopics: ["python", "career"],
        })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.getByText(/2 topics will be hidden in whitelist mode/i)
      ).toBeInTheDocument();
    });

    it("should not show info message in blacklist mode", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          activeTopics: ["javascript"],
        })
      );

      render(<TopicInclusionPanel />);

      expect(
        screen.queryByText(/will be hidden in whitelist mode/i)
      ).not.toBeInTheDocument();
    });
  });

  describe("info section", () => {
    it("should display how it works section", () => {
      render(<TopicInclusionPanel />);

      expect(screen.getByText("How it works")).toBeInTheDocument();
      expect(
        screen.getByText(/Your preferences are saved locally/i)
      ).toBeInTheDocument();
    });
  });

  describe("authorization boundary", () => {
    it("should not expose internal state implementation", () => {
      render(<TopicInclusionPanel />);

      // Verify only user-facing controls are rendered, not raw state
      expect(screen.queryByText(/preferences: {/i)).not.toBeInTheDocument();
      expect(screen.queryByTestId("debug-state")).not.toBeInTheDocument();
    });
  });
});
