# Search Cost Budgeting

## Overview

Search cost budgeting is a mechanism to prevent single requests from exhausting database resources by assigning a "cost" to complex search operations and rejecting requests that exceed a configured budget.

**Key principle**: Cost is calculated **before** database execution based on query parameters, allowing early rejection without hitting the database.

## Cost Calculation

Each search request is assigned a cost based on its complexity:

### Base Cost
- **5 points**: Core cost for any search (parsing and executing the search query)

### Pagination Cost
- **(page - 1) × 2 points**: Scales with page depth
  - Page 1: 0 points
  - Page 2: 2 points
  - Page 10: 18 points
  - Rationale: Deep pagination requires more row comparisons and is expensive

### Filter Costs
- **2 points per active filter**: Each of these adds complexity:
  - `anonymousOnly` filter
  - `requiresReview` filter
  - `gender` filter
  - `moderationStatus` filter
  - `minReactions`/`maxReactions` range
  - `minViews`/`maxViews` range

### Tag Filter Cost
- **3 points per tag** in the `tags` array
  - Rationale: Each tag adds a JOIN operation
  - 5 tags = 15 points

### Date Range Cost
- **3 points** when `startDate` or `endDate` is specified
  - Rationale: Range queries may prevent index utilization

### Sorting Cost
- **1 point** for non-relevance sorts (`sortBy` != 'relevance')
  - Rationale: Sorting by non-indexed columns requires additional work

## Examples

### Simple Search
```
q: "motivation"
page: 1

Cost: 5 (base) = 5
```

### Moderate Filtered Search
```
q: "career advice"
page: 3
tags: ["career", "motivation"]
gender: "male"
sortBy: "reactions"

Cost:
  5 (base)
  + 4 (pagination: (3-1)*2)
  + 6 (tags: 2*3)
  + 2 (gender filter)
  + 1 (sort)
  = 18
```

### Complex Query (Likely Rejected)
```
q: "test"
page: 100
tags: ["a", "b", "c", "d", "e"]
gender: "male"
startDate: 2025-01-01
endDate: 2025-12-31
minReactions: 10
maxReactions: 1000
minViews: 100
maxViews: 10000
anonymousOnly: true
sortBy: "views"

Cost:
  5 (base)
  + 198 (pagination: (100-1)*2)
  + 2 (anonymousOnly)
  + 2 (gender)
  + 15 (tags: 5*3)
  + 2 (reactions filter)
  + 2 (views filter)
  + 3 (date range)
  + 1 (sort)
  = 230
```

## Configuration

### Environment Variable

```bash
# Maximum cost allowed per search request
# Default: 100
# Set to 0 to disable enforcement (not recommended)
SEARCH_MAX_COST_PER_REQUEST=100
```

### Validation

The environment variable is validated at startup:
- Minimum: 0 (disables enforcement)
- Maximum: 10000 (prevents unreasonably high limits)
- Default: 100

## Behavior

### Success Path
When a search request is within the cost budget:
1. Cost is calculated synchronously (< 1ms)
2. Request proceeds to database execution
3. User receives search results

### Failure Path
When a search request exceeds the cost budget:
1. Cost is calculated synchronously
2. Request is rejected with HTTP 400 (BadRequestException)
3. Response includes:
   - Current cost of the request
   - Maximum budget
   - Suggestions for simplifying the query

**Example error response**:
```json
{
  "statusCode": 400,
  "message": "Search request is too complex (cost: 150, max: 100). Simplify by reducing page depth, removing filters, using fewer tags, or narrowing the date range.",
  "error": "Bad Request"
}
```

## User Guidance

If users encounter cost budget exceeded errors, they can:

1. **Reduce page depth**: Avoid deep pagination
   - Instead of page 100, start with page 1
   
2. **Remove filters**: Disable unnecessary filters
   - Gender, moderation status, reaction counts, etc.
   
3. **Use fewer tags**: Reduce the number of tags in search
   - Instead of 10 tags, search with 3-5
   
4. **Narrow the date range**: Use a shorter date range
   - Instead of full year, search last 30 days

5. **Simplify sorting**: Use relevance sort (the default)
   - Relevance sort has no additional cost

## API Impact

### Affected Endpoints

Both search endpoints apply cost budgeting before database execution:

- `GET /api/confessions/search` - Hybrid search
- `GET /api/confessions/search/fulltext` - Full-text search

### Backwards Compatibility

- Existing valid searches remain unaffected
- Only pathological queries (high cost) are rejected
- Default budget (100) allows typical searches
- Cost enforcement can be disabled by setting `SEARCH_MAX_COST_PER_REQUEST=0`

## Monitoring & Observability

### Metrics

Cost budgeting metrics are available through the existing search observability infrastructure:

- Search duration (already tracked)
- Result count (already tracked)
- Slow query warnings (already tracked)

### Logging

Cost budget violations are logged as BadRequestExceptions through the standard NestJS exception handler.

## Tuning

### Adjusting the Budget

Operators can tune the budget based on database performance:

```bash
# More restrictive (default: 100)
SEARCH_MAX_COST_PER_REQUEST=50

# More permissive
SEARCH_MAX_COST_PER_REQUEST=200

# Disable enforcement (use with caution)
SEARCH_MAX_COST_PER_REQUEST=0
```

### Cost Factors

The cost factors (5, 2, 3, 1 points) are hardcoded and represent the estimated relative complexity. To adjust them, modify `src/confession/search-cost.ts`:

- `baseQueryCost`: Base search execution cost
- Pagination: Multiply by 2 per page depth
- Filters: 2 points each
- Tag filters: 3 points each
- Date ranges: 3 points
- Sorting: 1 point for non-relevance

## Implementation Details

### Files Modified

- `src/confession/search-cost.ts`: Cost calculation and validation logic
- `src/confession/confession.service.ts`: Integration with search methods
- `src/config/app.config.ts`: Configuration exposure
- `src/config/env.validation.ts`: Environment variable validation

### Files Added

- `src/confession/search-cost.spec.ts`: 31 unit tests covering all scenarios
- Tests in `src/confession/confession.search.spec.ts`: Integration tests

### Cost Calculation Guarantees

1. **Deterministic**: Same query always produces same cost
2. **Early rejection**: Cost computed before database access
3. **Transparent**: Users see cost and budget in error messages
4. **Configurable**: Budget can be adjusted per environment

## Testing

The implementation includes comprehensive test coverage:

### Unit Tests (31 tests)
- Basic cost calculations for each factor
- Multiple simultaneous filters
- Edge cases (undefined fields, empty arrays)
- Real-world scenarios (simple to pathological)
- Budget enforcement (allow/reject)

### Integration Tests (8 tests)
- Cost validation in search endpoints
- Both search and fullTextSearch methods
- Budget enforcement can be disabled
- Database is not hit for expensive queries
- Helpful error messages

Run tests with:
```bash
npm run test -- src/confession/search-cost.spec.ts
npm run test -- src/confession/confession.search.spec.ts --testNamePattern="Search Cost Budgeting"
```

## Troubleshooting

### Queries Keep Getting Rejected

**Symptom**: Users report "Search request is too complex" errors

**Solution**:
1. Check the cost and current budget: `echo $SEARCH_MAX_COST_PER_REQUEST`
2. If budget is too low, increase it: `SEARCH_MAX_COST_PER_REQUEST=150`
3. Monitor query patterns to identify problematic filter combinations

### Performance Issues Despite Budget

**Symptom**: Search still slow even after cost budgeting

**Solution**:
1. Cost budgeting prevents pathological queries but doesn't optimize fast queries
2. Consider adding database indexes on frequently filtered columns
3. Monitor query execution time with observability tools

### Disable Cost Enforcement

**To disable** (use only in development or for specific use cases):

```bash
SEARCH_MAX_COST_PER_REQUEST=0
```

This disables all cost validation without code changes.

## Future Enhancements

1. **Per-user budgets**: Different limits for different user tiers
2. **Cost learning**: Automatically adjust factors based on actual query performance
3. **Adaptive budgets**: Scale budget based on database load
4. **Cost credits**: Users get X searches/day, expensive queries deduct more
