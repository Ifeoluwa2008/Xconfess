import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SearchDiscoveryController } from './search-discovery.controller';
import { SearchDiscoveryService } from './search-discovery.service';
import { SearchAbuseGuard } from './search-abuse.guard';
import { SavedSearch } from './entities/saved-search.entity';
import { SearchHistory } from './entities/search-history.entity';
import { UserDiscoveryPreference } from './entities/user-discovery-preference.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

describe('Search discovery topic facets', () => {
  let controller: SearchDiscoveryController;
  let service: SearchDiscoveryService;
  const query = jest.fn();

  beforeEach(async () => {
    query.mockReset().mockResolvedValue([
      { topic: 'career', count: 4 },
      { topic: 'family', count: 2 },
    ]);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SearchDiscoveryController],
      providers: [
        SearchDiscoveryService,
        {
          provide: getRepositoryToken(SavedSearch),
          useValue: { manager: { query } },
        },
        {
          provide: getRepositoryToken(SearchHistory),
          useValue: {},
        },
        {
          provide: getRepositoryToken(UserDiscoveryPreference),
          useValue: {},
        },
        {
          provide: SearchAbuseGuard,
          useValue: { assess: jest.fn() },
        },
      ],
    }).compile();

    controller = module.get(SearchDiscoveryController);
    service = module.get(SearchDiscoveryService);
  });

  it('returns bounded public topic counts without requiring a user context', async () => {
    await expect(controller.getTopicFacets()).resolves.toEqual([
      { topic: 'career', count: 4 },
      { topic: 'family', count: 2 },
    ]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("moderation_status = 'approved'"),
      [25],
    );
  });

  it('limits facet output and filters hidden or unapproved records in the aggregate query', async () => {
    await service.getPublicTopicFacets(100);

    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual([50]);
    expect(sql).toContain('c.is_deleted = false');
    expect(sql).toContain('c.is_hidden = false');
    expect(sql).toContain("c.moderation_status = 'approved'");
  });

  it('keeps personal discovery data endpoints authenticated', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      SearchDiscoveryController.prototype.getHistory,
    ) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        SearchDiscoveryController.prototype.getTopicFacets,
      ),
    ).toBeUndefined();
  });
});
