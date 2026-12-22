import { buildSearchQuerySuggestions } from "../searchRecoverySuggestions";

describe("buildSearchQuerySuggestions", () => {
  it("offers quote removal and a shorter term set for phrase queries", () => {
    expect(buildSearchQuerySuggestions('"work stress"')).toEqual([
      {
        label: "Search without quotation marks",
        query: "work stress",
      },
      {
        label: "Search fewer words: work",
        query: "work",
      },
    ]);
  });

  it("normalizes whitespace before removing the last term", () => {
    expect(buildSearchQuerySuggestions("  work    stress  burnout ")).toEqual([
      {
        label: "Search fewer words: work stress",
        query: "work stress",
      },
    ]);
  });

  it("does not invent a query recovery action for a plain single term", () => {
    expect(buildSearchQuerySuggestions("career")).toEqual([]);
  });
});
