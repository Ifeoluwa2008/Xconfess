# Topic Inclusion Control Feature

## Overview

The Topic Inclusion Control feature allows readers to manage which topics appear in discovery feeds without confusion with blocking/moderation or topic subscriptions.

**Key distinction:**
- **Topic Subscriptions**: Follow/unfollow topics for curated content (server-persisted)
- **Topic Inclusion**: Include/exclude topics from discovery feeds (locally persisted, applied on next feed request)

## Architecture

### Store: `useTopicInclusionStore`

Zustand-based store managing user preferences with two modes:

#### Blacklist Mode (Default)
- Users specify topics to **hide**
- All other topics appear in discovery
- Empty exclude list = see everything

#### Whitelist Mode
- Users specify topics to **show**
- Only these topics appear in discovery
- Empty include list = see nothing

#### State Structure
```typescript
{
  preferences: {
    mode: "blacklist" | "whitelist",
    includeList: Set<string>,        // Topics to show (whitelist mode)
    excludeList: Set<string>,        // Topics to hide (blacklist mode)
    lastUpdated: string,             // ISO timestamp
  },
  isLoading: boolean,
  error: string | null,
}
```

#### Persistence
- Uses browser localStorage with custom Set serialization
- Survives page reloads
- Clears with browser data

### Hook: `useTopicInclusionPreferences`

High-level interface for components:

```typescript
const {
  // Current state
  mode,                              // "blacklist" | "whitelist"
  activeTopics,                      // Topics in current mode's list
  hiddenTopics,                      // Topics that would be hidden
  lastUpdated,

  // Modifiers
  setMode,                           // Switch discovery mode
  addTopic,                          // Add to active list
  removeTopic,                       // Remove from active list
  toggleTopic,                       // Add/remove convenience method
  reset,                             // Clear all preferences

  // Queries
  isTopicIncluded,                   // Check if topic appears in discovery
  getInclusionQueryParams,           // Get API params for feed requests

  // State management
  isLoading,
  error,
  setLoading,
  setError,
} = useTopicInclusionPreferences();
```

#### Query Parameter Generation

For API integration, `getInclusionQueryParams()` returns:

**Blacklist mode (excluding topics):**
```typescript
{ excludedTopics: "javascript,career" }
```

**Whitelist mode (including topics):**
```typescript
{ includedTopics: "relationships,health" }
```

**Empty list:**
```typescript
{}  // No filtering applied
```

### Components

#### `TopicInclusionPanel` (Settings)
Full-featured settings panel for managing preferences:
- Mode selection (Blacklist/Whitelist)
- Topic input with Add button
- Display of active topics with remove buttons
- Reset button
- Error handling and loading states
- Informational text

**Usage:**
```tsx
import { TopicInclusionPanel } from "@/app/components/settings/TopicInclusionPanel";

<TopicInclusionPanel />
```

#### `TopicInclusionToggle` (Discovery)
Compact inline toggle for quick preference changes:
- Eye icon for included, EyeOff for excluded
- Contextual tooltip based on mode
- Optional text label
- Tailored for integration into feed/discovery UI

**Usage:**
```tsx
import { TopicInclusionToggle } from "@/app/components/discovery/TopicInclusionToggle";

<TopicInclusionToggle topic="javascript" showLabel={true} />
```

## Implementation Guide

### 1. Add to Settings Page

```tsx
import { TopicInclusionPanel } from "@/app/components/settings/TopicInclusionPanel";

export const SettingsPage = () => (
  <>
    <TopicSubscriptionsPanel />
    <TopicInclusionPanel />  {/* Add here */}
  </>
);
```

### 2. Integrate with Feed/Discovery

```tsx
import { useTopicInclusionPreferences } from "@/app/lib/hooks/useTopicInclusionPreferences";

const DiscoveryFeed = () => {
  const { getInclusionQueryParams } = useTopicInclusionPreferences();

  const { data } = useInfiniteConfessions({
    sort: "newest",
    ...getInclusionQueryParams(),  // Add inclusion params
  });

  return <ConfessionFeed confessions={data} />;
};
```

### 3. Add Inline Toggle to Topic Pages

```tsx
import { TopicInclusionToggle } from "@/app/components/discovery/TopicInclusionToggle";

const TopicHeader = ({ topic }) => (
  <div className="flex items-center justify-between">
    <h1>#{topic}</h1>
    <TopicInclusionToggle topic={topic} showLabel={true} />
  </div>
);
```

## Testing

### Test Files

- `app/lib/store/__tests__/topicInclusionStore.test.ts` - Store logic
- `app/lib/hooks/__tests__/useTopicInclusionPreferences.test.ts` - Hook integration
- `app/components/settings/__tests__/TopicInclusionPanel.test.tsx` - Settings UI
- `app/components/discovery/__tests__/TopicInclusionToggle.test.tsx` - Toggle UI

### Running Tests

```bash
npm run frontend:test -- topicInclusion
```

### Coverage Areas

✅ **Success Path**
- Add/remove topics
- Mode switching
- Query parameter generation
- UI interactions

✅ **Authorization/Privacy**
- No internal state exposure
- API credentials included
- Local storage scope

✅ **Failure/Retry**
- Error state handling
- Loading state management
- Preference rollback on error

## User Experience

### Discovery Flow

1. **User visits Settings**
   - Sees "Topic Discovery Preferences" panel
   - Understands difference from subscriptions
   - Chooses mode (hide/show)

2. **User manages topics**
   - Types topic name
   - Clicks Add or presses Enter
   - Sees active topics with remove buttons
   - Can reset all with one click

3. **User browses discovery**
   - Changes take effect on next page/feed load
   - Can use inline toggle to quickly hide/show topics
   - Preferences survive page reload

### Mode Explanations

**Hide Specific Topics (Blacklist)**
- Good for: "I don't want to see X topic"
- Default mode (less restrictive)
- See everything except hidden topics

**Show Only Selected Topics (Whitelist)**
- Good for: "I only want to see X topics"
- More restrictive discovery
- See only explicitly included topics

## Explanation & Help Text

### Panel Header
> Control which topics appear in your discovery feeds. Changes take effect on your next request. This is separate from topic subscriptions (follow/unfollow).

### Mode Labels
**Blacklist (default):**
- Hide Specific Topics
- See everything except topics you hide

**Whitelist:**
- Show Only Selected Topics
- See only topics you explicitly include

### Whitelist Mode Info
> Note: X topics will be hidden in whitelist mode. Only selected topics above will appear in discovery.

### How It Works
- Your preferences are saved locally in your browser
- Changes apply to the next feed load
- Clearing browser data will reset these preferences
- Topic subscriptions (follow/unfollow) are separate and server-persisted

## API Integration (Optional)

For server-side persistence across devices, the backend can support:

```typescript
// Sync to server
PUT /api/topic-inclusion/preferences
{
  "mode": "blacklist",
  "excludedTopics": ["javascript", "career"]
}

// Fetch from server
GET /api/topic-inclusion/preferences
```

The `topicInclusion.ts` API module provides client-side wrapper functions when needed.

## Edge Cases & Recovery

### Empty Feed in Whitelist Mode
- **What happens**: User adds topics to include list but sees no results
- **Recovery**: Reset button clears preferences, shows full feed
- **UI**: "Clear all preferences and reset to default" link always available when preferences exist

### Browser Storage Quota
- **What happens**: localStorage write fails silently
- **Recovery**: Preferences only persist in memory during session
- **UI**: No error shown (graceful degradation)

### Multiple Tabs/Windows
- **What happens**: Preferences sync across tabs via storage events
- **Recovery**: Automatic (uses storage event listeners)
- **UI**: Changes visible in other tabs within 1-2 seconds

## Future Enhancements

1. **Server-side persistence**: Sync preferences to user account for cross-device access
2. **Analytics**: Track which topics users hide/include for insights
3. **Recommendations**: Suggest topics based on hide/include patterns
4. **Trending override**: "Trending" feed could ignore user filters
5. **Scheduled preferences**: Auto-hide topics during certain hours
6. **Topic groups**: "Show only tech topics" = javascript, python, devops

## Validation

Run the validation suite:

```bash
npm run frontend:test
npm run frontend:typecheck
```

Both commands should pass without errors or warnings.
