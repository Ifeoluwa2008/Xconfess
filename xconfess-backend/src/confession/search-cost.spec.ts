import { BadRequestException } from '@nestjs/common';
import {
  calculateSearchCost,
  validateSearchCost,
  SearchCostBudget,
  DEFAULT_SEARCH_COST_BUDGET,
  SEARCH_COST_EXCEEDED_ERROR_CODE,
} from './search-cost';
import { SearchConfessionDto, SortBy } from './dto/search-confession.dto';

describe('Search Cost Budgeting', () => {
  describe('calculateSearchCost', () => {
    it('should calculate base cost for simple search', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5); // base cost only
    });

    it('should add pagination cost for deeper pages', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 2,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2); // base + (2-1)*2
    });

    it('should scale pagination cost with page depth', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 10,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 18); // base + (10-1)*2 = 5 + 18 = 23
    });

    it('should add cost for anonymousOnly filter', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        anonymousOnly: true,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2); // base + filter
    });

    it('should add cost for requiresReview filter', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        requiresReview: true,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2);
    });

    it('should add cost for gender filter', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        gender: 'male',
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2);
    });

    it('should add cost for moderation status filter', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        moderationStatus: 'approved',
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2);
    });

    it('should add cost for reaction count filters', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        minReactions: 10,
        maxReactions: 100,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2);
    });

    it('should add cost for view count filters', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        minViews: 50,
        maxViews: 1000,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 2);
    });

    it('should add cost per tag in tags filter', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        tags: ['motivation', 'career', 'stress'],
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 9); // base + 3 tags * 3 cost each
    });

    it('should add cost for date range filtering', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-01-31'),
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 3); // base + date range cost
    });

    it('should add cost for custom sorting (non-relevance)', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        sortBy: SortBy.REACTIONS,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 1); // base + sort cost
    });

    it('should not add cost for relevance sorting', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
        sortBy: SortBy.RELEVANCE,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5); // base only
    });

    it('should sum multiple filters and costs', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 10,
        anonymousOnly: true,
        gender: 'male',
        tags: ['motivation', 'career', 'stress', 'money', 'family'],
        startDate: new Date('2025-01-01'),
        sortBy: SortBy.VIEWS,
      };
      const cost = calculateSearchCost(dto);
      // base: 5
      // pagination (10-1)*2: 18
      // anonymousOnly: 2
      // gender: 2
      // 5 tags * 3: 15
      // date range: 3
      // sort: 1
      // total: 46
      expect(cost).toBe(46);
    });

    it('should handle undefined optional fields gracefully', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
      };
      expect(() => calculateSearchCost(dto)).not.toThrow();
      expect(calculateSearchCost(dto)).toBe(5);
    });
  });

  describe('validateSearchCost', () => {
    it('should allow search within budget', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
      };
      const budget: SearchCostBudget = { maxCostPerRequest: 10 };
      expect(() => validateSearchCost(dto, budget)).not.toThrow();
    });

    it('should allow search at exact budget limit', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
      };
      const budget: SearchCostBudget = { maxCostPerRequest: 5 };
      expect(() => validateSearchCost(dto, budget)).not.toThrow();
    });

    it('should reject search exceeding budget', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 10,
        tags: ['a', 'b', 'c', 'd', 'e'],
        startDate: new Date('2025-01-01'),
        sortBy: SortBy.REACTIONS,
      };
      const budget: SearchCostBudget = { maxCostPerRequest: 30 };
      expect(() => validateSearchCost(dto, budget)).toThrow(
        BadRequestException,
      );
    });

    it('should include helpful error message on budget exceeded', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 50,
      };
      const budget: SearchCostBudget = { maxCostPerRequest: 10 };
      try {
        validateSearchCost(dto, budget);
        fail('Should have thrown BadRequestException');
      } catch (error: any) {
        expect(error.message).toContain('too complex');
        expect(error.message).toContain('cost:');
        expect(error.message).toContain('max:');
        expect(error.message).toContain('Simplify');
      }
    });

    it('should return the calculated cost on success', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 1,
      };
      const budget: SearchCostBudget = { maxCostPerRequest: 100 };
      const cost = validateSearchCost(dto, budget);
      expect(cost).toBe(5);
    });
  });

  describe('Default Budget', () => {
    it('should have reasonable default limit', () => {
      expect(DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest).toBeGreaterThan(0);
      expect(DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest).toBeLessThan(1000);
    });

    it('should allow typical searches within default budget', () => {
      const typicalSearch: Partial<SearchConfessionDto> = {
        q: 'work stress',
        page: 5,
        tags: ['motivation', 'career'],
        gender: 'male',
        sortBy: SortBy.REACTIONS,
      };
      const cost = calculateSearchCost(typicalSearch);
      expect(cost).toBeLessThanOrEqual(
        DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest,
      );
    });
  });

  describe('Edge Cases', () => {
    it('should handle page 1 with zero pagination cost', () => {
      const dto1: Partial<SearchConfessionDto> = { q: 'test', page: 1 };
      const dto2: Partial<SearchConfessionDto> = { q: 'test' }; // page undefined
      expect(calculateSearchCost(dto1)).toBe(calculateSearchCost(dto2));
    });

    it('should handle empty tags array', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        tags: [],
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5); // base cost only
    });

    it('should handle only startDate without endDate', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        startDate: new Date('2025-01-01'),
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 3); // date range cost applies
    });

    it('should handle only endDate without startDate', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        endDate: new Date('2025-01-31'),
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5 + 3); // date range cost applies
    });

    it('should not double-count multiple reaction/view filters', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        minReactions: 10,
        maxReactions: 100,
        minViews: 50,
        maxViews: 1000,
      };
      const cost = calculateSearchCost(dto);
      // Should be 2 for reactions + 2 for views, not 4
      expect(cost).toBe(5 + 2 + 2);
    });

    it('should accumulate all active filters independently', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        page: 2,
        anonymousOnly: true,
        gender: 'female',
        tags: ['a'],
        startDate: new Date(),
        sortBy: SortBy.DATE,
      };
      const cost = calculateSearchCost(dto);
      // base: 5, pagination: 2, anonymousOnly: 2, gender: 2, tags: 3, date: 3, sort: 1
      expect(cost).toBe(5 + 2 + 2 + 2 + 3 + 3 + 1);
    });
  });

  describe('Real-world Scenarios', () => {
    it('should allow basic single-page search', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'motivation',
        page: 1,
        limit: 10,
      };
      const cost = calculateSearchCost(dto);
      expect(cost).toBe(5);
      expect(cost).toBeLessThanOrEqual(
        DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest,
      );
    });

    it('should allow moderate filtered search', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'career advice',
        page: 3,
        tags: ['career', 'motivation'],
        gender: 'male',
        sortBy: SortBy.REACTIONS,
      };
      const cost = calculateSearchCost(dto);
      // base: 5, pagination: 4, tags: 6, gender: 2, sort: 1 = 18
      expect(cost).toBe(18);
      expect(cost).toBeLessThanOrEqual(
        DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest,
      );
    });

    it('should identify pathological deep pagination with many filters', () => {
      const dto: Partial<SearchConfessionDto> = {
        q: 'test',
        page: 100, // Very deep pagination
        tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'], // 10 tags
        gender: 'other',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        minReactions: 100,
        maxReactions: 10000,
        minViews: 1000,
        maxViews: 100000,
        anonymousOnly: true,
        sortBy: SortBy.VIEWS,
      };
      const cost = calculateSearchCost(dto);
      // base: 5
      // pagination: 198
      // gender: 2
      // 10 tags: 30
      // reactions: 2
      // views: 2
      // date range: 3
      // anonymousOnly: 2
      // sort: 1
      // total: 245
      expect(cost).toBe(245);
      expect(cost).toBeGreaterThan(DEFAULT_SEARCH_COST_BUDGET.maxCostPerRequest);
    });
  });
});
