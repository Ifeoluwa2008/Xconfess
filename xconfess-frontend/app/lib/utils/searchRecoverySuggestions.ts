export interface SearchQuerySuggestion {
  label: string;
  query: string;
}

export function buildSearchQuerySuggestions(
  query: string,
): SearchQuerySuggestion[] {
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (!trimmed) return [];

  const suggestions: SearchQuerySuggestion[] = [];
  const withoutQuotes = trimmed.replace(/["']/g, "").trim();

  if (withoutQuotes && withoutQuotes !== trimmed) {
    suggestions.push({
      label: "Search without quotation marks",
      query: withoutQuotes,
    });
  }

  const terms = withoutQuotes.split(" ").filter(Boolean);
  if (terms.length > 1) {
    const shorterQuery = terms.slice(0, -1).join(" ");
    if (
      shorterQuery &&
      !suggestions.some(
        (suggestion) =>
          suggestion.query.toLowerCase() === shorterQuery.toLowerCase(),
      )
    ) {
      suggestions.push({
        label: `Search fewer words: ${shorterQuery}`,
        query: shorterQuery,
      });
    }
  }

  if (suggestions.length === 0) {
    const withoutPunctuation = trimmed
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (withoutPunctuation && withoutPunctuation !== trimmed) {
      suggestions.push({
        label: "Search without punctuation",
        query: withoutPunctuation,
      });
    }
  }

  return suggestions.slice(0, 2);
}
