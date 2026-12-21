# Registration Verification and Retention

New registrations are pending until their email address is verified. The API
returns the same `202` response for new, duplicate, and unavailable addresses:
`If the address can be used, a verification email has been sent.` Pending
accounts cannot sign in. Existing accounts are preserved as verified by the
database migration.

## Endpoints

- `POST /users/register` creates a pending account and sends a verification link.
- `POST /users/verify-email` accepts `{ "token": "..." }`. A successful token is
  single-use and activates the account.
- `POST /users/resend-verification` accepts `{ "email": "..." }` and always
  returns the same generic response, whether or not a pending account exists.

Verification tokens are generated with cryptographic randomness, stored only
as SHA-256 hashes, and expire after 24 hours by default. Resending replaces the
previous token. Email delivery failures leave the pending record available for
a safe resend; failures are not reported in a way that discloses account
existence.

## Retention and Operations

The daily scheduled cleanup permanently deletes stale pending-registration
records in batches. It does not delete verified accounts and excludes any
record whose verification token is still active, even if the configured
retention cutoff has passed. Deletions are conditional and safe to retry.
Each run writes a `user_registration_retention_cleanup` audit event with its
cutoff and scanned/deleted counts; it does not include email addresses,
usernames, or tokens.

| Environment variable | Default | Allowed range | Purpose |
| --- | ---: | ---: | --- |
| `REGISTRATION_RETENTION_DAYS` | `30` | 1–3650 | Age before a pending registration is eligible for deletion |
| `REGISTRATION_CLEANUP_BATCH_SIZE` | `100` | 1–1000 | Maximum records scanned/deleted per scheduled run |
| `REGISTRATION_VERIFICATION_TOKEN_TTL_HOURS` | `24` | 1–168 | Lifetime of a verification token |

Apply the backend migration before deployment. Validation:

```bash
npm --prefix xconfess-backend test -- --runTestsByPath \
  src/user/registration-retention.service.spec.ts \
  src/user/user-public.controller.spec.ts \
  src/auth/registration-verification.spec.ts
npm --prefix xconfess-backend test -- --runTestsByPath \
  src/config/env.validation.spec.ts \
  --testNamePattern='registration retention and verification settings'
npm --prefix xconfess-frontend test -- --runTestsByPath \
  app/lib/api/__tests__/authService.register.test.ts
```
