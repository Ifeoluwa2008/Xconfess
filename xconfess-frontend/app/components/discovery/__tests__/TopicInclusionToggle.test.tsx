/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { TopicInclusionToggle } from "../TopicInclusionToggle";
import { useTopicInclusionPreferences } from "@/app/lib/hooks/useTopicInclusionPreferences";

jest.mock("@/app/lib/hooks/useTopicInclusionPreferences");

const mockUseTopicInclusionPreferences =
  useTopicInclusionPreferences as jest.MockedFunction<
    typeof useTopicInclusionPreferences
  >;

describe("TopicInclusionToggle", () => {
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
    it("should render as a button", () => {
      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toBeInTheDocument();
    });

    it("should render with topic in title/aria-label in blacklist mode (included)", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute(
        "title",
        expect.stringContaining("javascript")
      );
    });

    it("should render with topic in title/aria-label in blacklist mode (excluded)", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          isTopicIncluded: jest.fn(() => false),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute(
        "title",
        expect.stringContaining("javascript")
      );
    });
  });

  describe("icons and labels", () => {
    it("should show Eye icon when topic is included", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => true),
        })
      );

      const { container } = render(<TopicInclusionToggle topic="javascript" />);
      // Eye icon has specific SVG attributes
      expect(container.querySelector("svg")).toBeInTheDocument();
    });

    it("should show EyeOff icon when topic is excluded", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => false),
        })
      );

      const { container } = render(<TopicInclusionToggle topic="javascript" />);
      expect(container.querySelector("svg")).toBeInTheDocument();
    });

    it("should display text label when showLabel is true", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(
        <TopicInclusionToggle topic="javascript" showLabel={true} />
      );

      expect(screen.getByText("Show")).toBeInTheDocument();
    });

    it("should not display text label when showLabel is false", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(
        <TopicInclusionToggle topic="javascript" showLabel={false} />
      );

      expect(screen.queryByText("Show")).not.toBeInTheDocument();
    });
  });

  describe("blacklist mode behavior", () => {
    beforeEach(() => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
        })
      );
    });

    it("should show 'Stop hiding' tooltip when topic is included (not hidden)", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("title", expect.stringContaining("Stop hiding"));
    });

    it("should show 'Hide' tooltip when topic is excluded", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          isTopicIncluded: jest.fn(() => false),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("title", expect.stringContaining("Hide"));
    });

    it("should call toggleTopic when clicked", () => {
      const mockToggleTopic = jest.fn();
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          toggleTopic: mockToggleTopic,
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      fireEvent.click(screen.getByRole("button"));

      expect(mockToggleTopic).toHaveBeenCalledWith("javascript");
    });
  });

  describe("whitelist mode behavior", () => {
    it("should show 'Include' tooltip when topic is excluded in whitelist mode", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "whitelist",
          isTopicIncluded: jest.fn(() => false),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("title", expect.stringContaining("Include"));
    });

    it("should show 'Stop showing' tooltip when topic is included in whitelist mode", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "whitelist",
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("title", expect.stringContaining("Stop showing"));
    });
  });

  describe("custom className", () => {
    it("should apply custom className", () => {
      render(
        <TopicInclusionToggle
          topic="javascript"
          className="custom-class"
        />
      );

      const button = screen.getByRole("button");
      expect(button).toHaveClass("custom-class");
    });
  });

  describe("success path workflow", () => {
    it("should complete a full workflow: render, check state, and toggle", () => {
      const mockToggleTopic = jest.fn();

      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          mode: "blacklist",
          isTopicIncluded: jest.fn(() => true),
          toggleTopic: mockToggleTopic,
        })
      );

      render(<TopicInclusionToggle topic="javascript" showLabel={true} />);

      // Should initially show as included
      expect(screen.getByText("Show")).toBeInTheDocument();

      // Click to toggle
      fireEvent.click(screen.getByRole("button"));

      expect(mockToggleTopic).toHaveBeenCalledWith("javascript");
    });
  });

  describe("authorization boundaries", () => {
    it("should not expose store internals", () => {
      const { container } = render(
        <TopicInclusionToggle topic="javascript" />
      );

      expect(container.textContent).not.toMatch(/preferences/i);
      expect(container.textContent).not.toMatch(/store/i);
    });
  });

  describe("accessibility", () => {
    it("should have proper aria-label", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => true),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("aria-label");
    });

    it("should have title attribute for tooltip", () => {
      mockUseTopicInclusionPreferences.mockReturnValue(
        createMockHook({
          isTopicIncluded: jest.fn(() => false),
        })
      );

      render(<TopicInclusionToggle topic="javascript" />);

      const button = screen.getByRole("button");
      expect(button).toHaveAttribute("title");
    });
  });
});
