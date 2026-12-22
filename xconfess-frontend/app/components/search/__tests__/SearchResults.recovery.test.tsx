import { fireEvent, render, screen } from "@testing-library/react";
import { axe, toHaveNoViolations } from "jest-axe";
import { SearchResults } from "../SearchResults";

expect.extend(toHaveNoViolations);

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

describe("SearchResults recovery suggestions", () => {
  const onUseSuggestion = jest.fn();

  beforeEach(() => {
    onUseSuggestion.mockClear();
  });

  const renderEmptyState = (overrides: Partial<React.ComponentProps<typeof SearchResults>> = {}) =>
    render(
      <SearchResults
        results={[]}
        query={'"work stress"'}
        isLoading={false}
        isEmpty
        hasSearched
        page={1}
        hasMore={false}
        onUseSuggestion={onUseSuggestion}
        recoveryTopics={["career", "family"]}
        {...overrides}
      />,
    );

  it("offers explicit query broadening and public topic controls", () => {
    renderEmptyState();

    expect(screen.getByRole("heading", { name: /no confessions match/i })).toBeVisible();
    expect(screen.getByRole("group", { name: "Broaden your search" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Explore public topics" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Search without quotation marks: work stress" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search public topic career" })).toBeInTheDocument();
    expect(onUseSuggestion).not.toHaveBeenCalled();
  });

  it("uses a chosen suggestion only after activation", () => {
    renderEmptyState();

    fireEvent.click(
      screen.getByRole("button", { name: "Search without quotation marks: work stress" }),
    );

    expect(onUseSuggestion).toHaveBeenCalledWith("work stress");
  });

  it("keeps the recovery controls accessible", async () => {
    const { container } = renderEmptyState({
      onRetry: jest.fn(),
      hasActiveFilters: true,
      onClearFilters: jest.fn(),
    });

    expect(await axe(container)).toHaveNoViolations();
  });

  it("surfaces facet load errors and exposes a retry control", () => {
    const onRetryRecoveryTopics = jest.fn();
    renderEmptyState({
      recoveryTopics: [],
      recoveryTopicsError: "Topic suggestions could not be loaded.",
      onRetryRecoveryTopics,
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry topic suggestions" }));
    expect(onRetryRecoveryTopics).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Topic suggestions could not be loaded.",
    );
  });
});
