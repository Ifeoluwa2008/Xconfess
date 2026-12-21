# Adding a notification event

This guide follows the current backend notification pipeline from the
transaction that creates an event through queued delivery. Keep an event
addition end-to-end: an event that is persisted but not dispatched, delivered
but not preference-aware, or absent from the client contract is incomplete.

## 1. Define the event and its payload

Start with the existing event producers and outbox record:

- `xconfess-backend/src/common/entities/outbox-event.entity.ts` defines the
  persisted `type`, `domain`, `eventVersion`, JSONB `payload`, and idempotency
  key.
- Producers such as
  `xconfess-backend/src/comment/comment.service.ts`,
  `xconfess-backend/src/messages/messages.service.ts`,
  `xconfess-backend/src/reaction/reaction.service.ts`, and
  `xconfess-backend/src/report/reports.service.ts` write outbox records as part
  of their database transaction.
- `xconfess-backend/src/notifications/services/outbox-dispatcher.service.ts`
  claims events and decides which types are dispatched.

Choose a stable, descriptive event name and a minimal payload. Include only
identifiers and fields required by delivery. Do not place confession text,
message contents, email addresses, credentials, or tokens in event metadata,
correlation IDs, logs, or metrics.

## 2. Wire dispatch, delivery preferences, and presentation

Update the dispatch cases in
`xconfess-backend/src/notifications/services/outbox-dispatcher.service.ts`.
The dispatcher hands supported events to
`xconfess-backend/src/notifications/services/notification.service.ts`, which
checks background-job state, block/mute rules, and delivery preferences before
enqueueing work for
`xconfess-backend/src/notifications/processors/notification.processor.ts`.

If the event introduces a new notification category, update the relevant
preference mapping in
`xconfess-backend/src/notifications/notification-channel-preferences.ts` and
the recipient preference contract in
`xconfess-backend/src/notifications/entities/notification-preference.entity.ts`.
Email content and per-event email behavior live in
`xconfess-backend/src/notifications/services/email-notification.service.ts`;
new copy must have a safe generic fallback and respect opt-outs. The current
email copy is authored in that service rather than a notification-specific
translation catalog. If the product requires localized copy, add it through
the project's supported localization mechanism and test the recipient-locale
selection; do not infer a locale from untrusted event payload text.

For visible in-app changes, review the client contract and rendering in
`xconfess-frontend/app/types/notifications.ts` and
`xconfess-frontend/app/components/notifications/NotificationItem.tsx`.
Preserve older payload compatibility and avoid showing sensitive payload
fields to the wrong recipient.

## 3. Check schema compatibility

An outbox type is currently a string and its payload is JSONB. Keep those
records readable by old workers during rolling deploys: use additive payload
fields with safe defaults, version an incompatible payload contract, and
teach consumers to handle both supported versions before removing an old
shape.

The persisted notification `type` is a PostgreSQL enum declared by
`xconfess-backend/src/notifications/entities/notification.entity.ts`. Adding an
enum member requires a forward-only-compatible migration in
`xconfess-backend/migrations/` or `xconfess-backend/src/migrations/`; do not
rename or remove an enum value while older app instances or stored rows may
still use it. Update notification DTOs and API/client types whenever the
external contract changes. Use
`xconfess-backend/scripts/migration-rehearsal.ts` and its versioned
`xconfess-backend/test/fixtures/migrations/` snapshot when a schema change
needs a historical compatibility rehearsal.

## 4. Review data flow, authorization, and failure behavior

Confirm the producer is authorized to create the event and that its outbox
write shares the business transaction. Verify recipient ownership and
block/mute and preference checks at the delivery boundary. Assess every new
field, log, metric, queue payload, and client response against
`docs/data-flow-threat-model-checklist.md`; synthetic fixtures must not contain
production or real user data.

Cover the event's successful dispatch, unauthorized or privacy-suppressed
delivery, duplicate/idempotent processing, and retry/DLQ behavior. Existing
focused tests include:

- `xconfess-backend/src/notifications/services/outbox-dispatcher.service.spec.ts`
- `xconfess-backend/src/notifications/services/notification.service.spec.ts`
- `xconfess-backend/src/notifications/notification-retry-fault-injection.spec.ts`
- producer tests adjacent to the changed comment, message, reaction, or report
  service

## Validation commands

From the repository root, run the focused notification tests:

```bash
npm --prefix xconfess-backend test -- --runTestsByPath \
  src/notifications/services/outbox-dispatcher.service.spec.ts \
  src/notifications/services/notification.service.spec.ts \
  src/notifications/notification-retry-fault-injection.spec.ts
```

If the change adds a database migration, also run:

```bash
npm run check:migration-compatibility
npm run migration:rehearsal --workspace=xconfess-backend
```

For notification client changes, run:

```bash
npm run frontend:test
npm run frontend:typecheck
```

Before opening the PR, validate documentation commands and links from the
repository root:

```bash
npm run ci:doc-audit && npm run ci:doc-links
```
