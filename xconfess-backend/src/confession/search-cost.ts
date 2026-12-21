/**
 * Search Cost Budgeting
 *
 * Prevents single requests from exhausting database resources by assigning a
 * "cost" to complex search operations and rejecting requests that exceed a
 * configured budget.
 *
 * Cost is computed before database execution based on the query parameters.
 * This allows early rejection without hitting the database.
 */

import { BadRequestException } from '@nestjs/common';
import { SearchConfessionDto } from './dto/search-confession.dto';

/**
 * Cost basis for search operations.
 * Each factor contributes to the estimated query complexity.
 */
export interface SearchCostFactors {
  baseQueryCost: number; // Base cost for any search
  paginationCost: number; // Cost scaled by page number
  filterCost: number; // Cost for each active filter
  tagFilterCost: number; // Additional cost per tag in filter
  dateRangeQueryCost: number; // Cost for date range queries
  sortingCost: number; // Cost for custom sort operations
}

/**
 * Cost budget configuration.
 * Allows operators to set maximum acceptable cost for a single request.
 */
export interface SearchCostBudget {
  maxCostPerRequest: number; // Maximum cost allowed per request
}

/**
 * Calculate the estimated cost of a search query before execution.
 *
 * Cost is computed as a sum of factors:
 *  1. Base cost (5) – cost of parsing and executing the core search query
 *  2. Pagination cost – cost increases with page depth: (page - 1) * 2
 *     Rationale: deep pagination requires more row comparisons
 *  3. Filter cost – cost for each optional filter: 2 per filter type
 *     Active filters: anonymousOnly, requiresReview, gender, moderationStatus
 *  4. Tag filter cost – additional cost per tag: 3 per tag
 *     Rationale: each tag adds a join operation
 *  5. Date range cost – cost for startDate/endDate range: 3
 *     Rationale: range queries may prevent index utilization
 *  6. Sorting cost – cost for non-relevance sorts: 1 for custom sort
 *     Rationale: sorting by non-indexed columns requires additional work
 *
 * Example cost calculations:
 *  - Basic search "work stress" page 1: 5 (base) = 5
 *  - Page 10 of same search: 5 + (10-1)*2 = 23
 *  - With anonymousOnly + 3 tags: 5 + 2 + (3*3) = 18
 *  - Date range + sorting: 5 + 3 + 1 = 9
 *
 * Total example: page 10, anonymousOnly, gender filter, 5 tags, date range, sort by views:
 *   5 (base) + 18 (page 10) + 2 (anonymousOnly) + 2 (gender) + 15 (5 tags) + 3 (date range) + 1 (sort) = 46
 */
export function calculateSearchCost(dto: Partial<SearchConfessionDto>): number {
  const factors: SearchCostFactors = {
    baseQueryCost: 5,
    paginationCost: 0,
    filterCost: 0,
    tagFilterCost: 0,
    dateRangeQueryCost: 0,
    sortingCost: 0,
  };

  // Pagination cost: deep pagination is more expensive
  const page = dto.page ?? 1;
  if (page > 1) {
    factors.paginationCost = (page - 1) * 2;
  }

  // Filter costs: each active filter adds complexity
  if (dto.anonymousOnly) {
    factors.filterCost += 2;
  }
  if (dto.requiresReview) {
    factors.filterCost += 2;
  }
  if (dto.gender) {
    factors.filterCost += 2;
  }
  if (dto.moderationStatus) {
    factors.filterCost += 2;
  }
  if (dto.minReactions !== undefined || dto.maxReactions !== undefined) {
    factors.filterCost += 2;
  }
  if (dto.minViews !== undefined || dto.maxViews !== undefined) {
    factors.filterCost += 2;
  }

  // Tag filter cost: each tag adds a join
  const tagCount = dto.tags?.length ?? 0;
  if (tagCount > 0) {
    factors.tagFilterCost = tagCount * 3;
  }

  // Date range cost
  if (dto.startDate || dto.endDate) {
    factors.dateRangeQueryCost = 3;
  }

  // Sorting cost: non-relevance sorts may require additional operations
  // Relevance sort is included in base cost and no additional cost
  if (dto.sortBy && dto.sortBy !== 'relevance') {
    factors.sortingCost = 1;
  }

  const totalCost =
    factors.baseQueryCost +
    factors.paginationCost +
    factors.filterCost +
    factors.tagFilterCost +
    factors.dateRangeQueryCost +
    factors.sortingCost;

  return totalCost;
}

/**
 * Validate that a search request stays within the configured cost budget.
 *
 * @param dto Search request parameters
 * @param budget Cost budget configuration
 * @returns The calculated cost if valid
 * @throws BadRequestException if cost exceeds budget
 */
export function validateSearchCost(
  dto: Partial<SearchConfessionDto>,
  budget: SearchCostBudget,
): number {
  const cost = calculateSearchCost(dto);

  if (cost > budget.maxCostPerRequest) {
    throw new BadRequestException(
      `Search request is too complex (cost: ${cost}, max: ${budget.maxCostPerRequest}). ` +
        `Simplify by reducing page depth, removing filters, using fewer tags, or narrowing the date range.`,
    );
  }

  return cost;
}

/**
 * Error code returned when a search exceeds the cost budget.
 * Clients should use this to provide context-specific error handling.
 */
export const SEARCH_COST_EXCEEDED_ERROR_CODE = 'SEARCH_COST_EXCEEDED';

/**
 * Default cost budget when not configured.
 * Allows complex queries but prevents truly pathological cases.
 */
export const DEFAULT_SEARCH_COST_BUDGET: SearchCostBudget = {
  maxCostPerRequest: 100,
};
