# Topic Inclusion Control - Quick Reference

## 30-Second Overview
Users can include/exclude topics from discovery feeds using two modes:
- **Blacklist** (default): Hide specific topics, see everything else
- **Whitelist**: Show only specific topics

## Files at a Glance

| File | Purpose | Size |
|------|---------|------|
| `app/lib/store/topicInclusionStore.ts` | Zustand store, persistent state | 256 lines |
| `app/lib/hooks/useTopicInclusionPreferences.ts` | High-level hook | 61 lines |
| `app/components/settings/TopicInclusionPanel.tsx` | Settings UI | 179 lines |
| `app/components/discovery/TopicInclusionToggle.tsx` | Inline toggle | 67 lines |
| `app/lib/api/topicInclusion.ts` | API layer (optional) | 58 lines |

## Add to Settings (1 line)

```tsx
import { TopicInclusionPanel } from "@/app/components/settings/TopicInclusionPanel";

<TopicInclusionPanel />
```

## Integrate with Feed (1 line)

```tsx
const { data } = useInfiniteConfessions({
  sort: "newest",
  ...useTopicInclusionPreferences().getInclusionQueryParams(),
});
```

## Add Inline Toggle (3 lines)

```tsx
import { TopicInclusionToggle } from "@/app/components/discovery/TopicInclusionToggle";

<TopicInclusionToggle topic="javascript" showLabel={true} />
```

## Hook API

```tsx
const {
  mode,                    // "blacklist" | "whitelist"
  activeTopics,            // string[] - in current list
  
  setMode,                 // switch mode
  addTopic, removeTopic,   // manage list
  toggleTopic,             // add/remove convenience
  
  isTopicIncluded,         // check if topic appears
  getInclusionQueryParams, // → { excludedTopics?: "..." } or { includedTopics?: "..." }
  
  reset,                   // clear all
  isLoading, error,        // states
} = useTopicInclusionPreferences();
```

## Query Parameters Generated

```typescript
// Blacklist mode:
getInclusionQueryParams() → { excludedTopics: "javascript,career" }

// Whitelist mode:
getInclusionQueryParams() → { includedTopics: "health,relationships" }

// No preferences:
getInclusionQueryParams() → {}
```

## Component Props

### TopicInclusionPanel
```tsx
<TopicInclusionPanel />  {/* No props needed */}
```

### TopicInclusionToggle
```tsx
<TopicInclusionToggle
  topic="javascript"              // Required
  showLabel={true}                // Optional
  className="custom-class"        // Optional
/>
```

## Tests

```bash
# Run all tests
npm run frontend:test

# Run type check
npm run frontend:typecheck

# Run both (as per requirements)
npm run frontend:test && npm run frontend:typecheck
```

**Test counts:**
- Store tests: 20
- Hook tests: 15
- Settings panel tests: 28
- Toggle tests: 20
- **Total: 83 tests**

## Storage

**Key:** `xconfess-topic-inclusion`  
**Type:** localStorage (persists across page reloads)  
**Scope:** Per browser/domain  
**Clears with:** Browser data/cache

## Persistence

- ✅ Survives page reload
- ✅ Syncs across tabs (via storage events)
- ✅ Lost when browser data cleared
- ✅ Lost in private/incognito mode

## User Flow

1. User goes to Settings
2. Sees "Topic Discovery Preferences" panel
3. Chooses mode: Hide or Show
4. Enters topic name, clicks Add
5. Changes take effect on **next feed load**
6. Can use inline toggle for quick changes
7. Can reset all with one click

## Browser Compatibility

✅ All modern browsers with:
- localStorage API
- storage events
- ES2015+

## Related Files (For Reference)

- `app/lib/api/queryKeys.ts` - Has `topicInclusion` query key
- `browser-persistence-allowlist.json` - Already updated
- Tests: `__tests__/` folders in each module

## Common Tasks

### Check if topic included
```tsx
const included = useTopicInclusionPreferences().isTopicIncluded("javascript");
```

### Add a topic to current mode
```tsx
useTopicInclusionPreferences().addTopic("career");
```

### Get API params for feed
```tsx
const params = useTopicInclusionPreferences().getInclusionQueryParams();
// Use in: useInfiniteConfessions({ ...params })
```

### Reset all preferences
```tsx
useTopicInclusionPreferences().reset();
```

### Switch mode
```tsx
useTopicInclusionPreferences().setMode("whitelist");
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Preferences not saved | Check localStorage in DevTools |
| Changes not on feed | Verify `getInclusionQueryParams()` in API call |
| Cross-tab sync failing | Check storage events in Network tab |
| Component not updating | Verify hook called at component level |

## Documentation Map

- **What?** → `TOPIC_INCLUSION_FEATURE.md`
- **How to integrate?** → `TOPIC_INCLUSION_INTEGRATION.md`
- **Implementation status?** → `TOPIC_INCLUSION_IMPLEMENTATION_SUMMARY.md`
- **Quick ref?** → `TOPIC_INCLUSION_QUICK_REF.md` (this file)

## Key Distinctions

| Concept | Storage | Scope | Purpose |
|---------|---------|-------|---------|
| **Subscriptions** | Server | Per user | Follow topics for notifications |
| **Inclusion** | Browser | Per device | Filter discovery feeds |
| **Blocking** | Server | Per user | Moderation/harassment |

## Next Steps

1. Add `TopicInclusionPanel` to settings
2. Call `getInclusionQueryParams()` in feed API
3. Optionally add `TopicInclusionToggle` to discovery UI
4. Run tests: `npm run frontend:test && npm run frontend:typecheck`
5. Test with actual feed requests

## Support

See full documentation files for:
- Error scenarios and recovery
- Accessibility details
- Security considerations
- Performance tuning
- Future enhancements
