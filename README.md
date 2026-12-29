# or3-provider-clerk

Version `0.0.14` uses Clerk Core 3 and the Vue `Show` component for the sidebar and lock page. Remove the OR3 Chat patch for `0.0.13` when upgrading.

Starting with `0.0.15`, open **More → Sign out** on mobile to end the current Clerk session.
**Account** opens profile settings. On desktop, choose **Sign out** from the
avatar menu. Disconnecting OpenRouter is a separate action.

The auth UI adapter exposes `openSignIn()` through Clerk's client API. Updated
hosts use it to open Clerk's existing sign-in modal directly from chat cards and
blocked sends, including when mobile navigation is closed.

Requires **Node.js 24.22.1 or newer on the 24.x line**, matching OR3 Chat. Development and CI pin **24.24.0** in `.node-version`.

Clerk authentication provider for [OR3 Chat](https://github.com/or3-chat/or3-chat) — SSR-safe auth middleware, token brokering, and session management via Clerk.

## What It Provides

- **SSR auth middleware** (`00.clerk`) — runs Clerk's `clerkMiddleware()` so `event.context.auth` is available to downstream SSR endpoints
- Clerk session tokens are restricted to the exact origins in `OR3_ALLOWED_ORIGINS` and `OR3_PUBLIC_DOMAIN`; configure at least one for production. Verified primary-email profile enrichment is cached for at most 30 seconds while every request still authenticates its token.
- **`AuthProvider`** (`clerk`) — resolves OR3 sessions from the Clerk SSR context and validates the session JWT
- **Signing in to OR3's Mac app** — `startAppSession` makes a Clerk sign-in token that works once, for a minute, and `finishAppSignIn` trades it for a session in the app's own window. It needs nothing beyond the usual Clerk keys. The browser and the app hold separate sessions
- **Server `ProviderTokenBroker`** (`clerk`) — mints Clerk JWT template tokens (e.g. the Convex template) for SSR endpoints
- **Client auth token broker** — exposes Clerk session tokens through `useAuthTokenBroker()` for direct-mode sync providers
- **Admin auth adapter** — reports Clerk key configuration status/warnings in the admin dashboard
- **Auth UI + lock page adapters** — registers `SidebarAuthButtonClerk` and `ClerkLockPage` with the core auth UI registry
- **Session/logout bridge** — client plugin that refreshes the OR3 session on Clerk changes and tears down local state on sustained sign-out

This is an auth-only provider. Pair it with a sync provider (e.g. `or3-provider-convex`) and a storage provider (e.g. `or3-provider-fs`) for a complete stack.

Version `0.0.12` fixes session-refresh handshakes on plain HTTP origins such as
localhost. Handshake cookies marked `SameSite=None` without `Secure` are changed
to `SameSite=Lax` so browsers retain the refreshed session. Cookies that already
carry `Secure`, redirect headers, and the normal authentication checks are preserved.

## Install

```bash
bun add or3-provider-clerk
```

For local development (sibling repo):

```bash
# From the or3-chat root:
bun add or3-provider-clerk@link:../or3-provider-clerk
```

Add the module to your generated provider list:

```ts
export const or3ProviderModules = [
  'or3-provider-clerk/nuxt',
  // ... other providers
] as const;
```

## Environment

| Variable | Required | Default | Description |
|---|---|---|---|
| `SSR_AUTH_ENABLED` | **Yes** | `false` | Must be `true` for the provider to activate (maps to `runtimeConfig.auth.enabled`) |
| `AUTH_PROVIDER` | Yes | `clerk` | Must be `clerk` (alias `OR3_AUTH_PROVIDER` is also accepted by the host) |
| `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Yes** | — | Clerk publishable key, client-side (maps to `runtimeConfig.public.clerkPublishableKey`) |
| `NUXT_CLERK_SECRET_KEY` | **Yes** | — | Clerk secret key, server-side only (maps to `runtimeConfig.clerkSecretKey`) |
| `OR3_ALLOWED_ORIGINS` | One origin source | — | Comma-separated exact origins permitted to issue Clerk session tokens, such as `https://chat.example.com`; local development can use `http://localhost:3000` |
| `OR3_PUBLIC_DOMAIN` | One origin source | — | Public deployment hostname or exact HTTPS origin, added to the allowed Clerk origins; localhost hostnames must instead be configured in `OR3_ALLOWED_ORIGINS` |

Get keys from the Clerk dashboard (API Keys page).

## Startup validation

When SSR auth is enabled and `AUTH_PROVIDER=clerk`, the register plugin validates Clerk keys at startup:

- **Missing keys fail startup** — a missing publishable or secret key throws and prevents the server from starting.
- **Test keys are rejected in production** — in `NODE_ENV=production`, keys starting with `pk_test_` or `sk_test_` are refused. Use live (`pk_live_`/`sk_live_`) keys for production instances.
- **Trusted origins are required at startup** — configure at least one exact origin with `OR3_ALLOWED_ORIGINS` or `OR3_PUBLIC_DOMAIN`. Request headers never supply this trust configuration.

The provider is otherwise inert: middleware, server plugin, and client plugins all no-op when SSR auth is disabled or the active provider is not `clerk`, so static builds are unaffected.

## Host integration

The provider registers itself via the OR3 hook/registry system at startup:

- **Auth provider**: `clerkAuthProvider` — resolves sessions from the Clerk middleware context, validates the JWT `exp` claim, and fetches the full user profile via the Clerk Backend SDK
- **Token broker**: `ClerkTokenBroker` — mints Clerk JWT template tokens (`getToken({ template })`) for direct-mode providers and SSR token requests
- **Admin auth adapter**: reports publishable/secret key configuration status in the admin dashboard
- **Middleware**: `00.clerk` — runs Clerk's `clerkMiddleware()` on every request when SSR auth is enabled and the provider is `clerk` (name-prefixed `00.` so it runs before other middleware)
- **Client plugins**: auth token broker, session/logout bridge, and auth UI adapter registration

The registered sidebar auth adapter accepts `layout="rail"` (default) and
`layout="more-sheet"`. The More-sheet layout renders a full-width Account or
Login row using the host's shared `.more-row` anatomy; signed-in Account opens
the Clerk user profile directly.

Session provisioning requires a primary email whose Clerk verification status is `verified`; absent or unverified primary addresses cause the session to be rejected.

OR3 registration policy (`open`, `invite_only`, or `disabled`), bootstrap-owner
provisioning, signup/workspace invites, workspace membership, administrator access,
and settings are enforced by the host and selected sync provider. Clerk manages
credentials and its signup UI; creating a Clerk identity does not bypass OR3's
registration policy. Invite links must be opened on the OR3 deployment so the
host can retain their token through sign-in, and the verified primary email must
match the invite address.

## Token brokering

Clerk issues provider-specific JWTs via **JWT templates** configured in the Clerk dashboard. The token broker passes the request's `template` through to `session.getToken({ template })`, so each direct-mode sync provider (e.g. Convex direct mode) gets a token for its own template without core code depending on the Clerk SDK. If no template is requested, Clerk's default session token is used. Empty or failed token minting is logged and returns `null` rather than throwing.

Account switches require a host with the session refresh `shouldCommit` hook. The bridge waits for matching Clerk and server identities before running logout cleanup for the previous OR3 account and publishing the replacement session. Workspace cache retention follows the host logout policy. Failed checks and incomplete Clerk profiles leave local data intact.

Client token requests share an in-flight mint only within the same Clerk session
and template. Switching accounts cannot reuse another session's pending token.
Session recovery succeeds only after a non-empty token is obtained. Client token,
status, recovery, and logout adapters activate only when Clerk is selected and SSR
auth is enabled.

## Runtime entrypoints

| File | Purpose |
|---|---|
| `src/module.ts` | Nuxt module entry — installs `@clerk/nuxt`, registers middleware/plugins |
| `src/runtime/server/middleware/00.clerk.ts` | Clerk middleware (session resolution, gated on SSR auth + provider) |
| `src/runtime/server/plugins/register.ts` | Registers auth provider + token broker + admin adapter; startup key validation |
| `src/runtime/server/auth/clerk-auth-provider.ts` | Auth provider implementation |
| `src/runtime/server/auth/index.ts` | Auth provider barrel export |
| `src/runtime/server/token-broker/clerk-token-broker.ts` | Server token broker for Clerk JWT template tokens |
| `src/runtime/server/admin/adapters/auth-clerk.ts` | Admin auth adapter |
| `src/runtime/plugins/auth-token-broker.client.ts` | Client plugin — bridges token broker to client-side sync providers |
| `src/runtime/plugins/session-logout-bridge.client.ts` | Client plugin — handles logout/session-change events |
| `src/runtime/plugins/clerk-auth-ui.client.ts` | Client plugin — registers auth UI + lock page adapters |
| `src/runtime/components/SidebarAuthButtonClerk.client.vue` | Sidebar auth button component |
| `src/runtime/components/ClerkLockPage.client.vue` | Lock page component |
| `src/runtime/lib/wait-for-clerk.client.ts` | Waits for the client Clerk SDK to load |
| `src/runtime/lib/clerk-token-flight.client.ts` | Single-flight dedupe for `session.getToken` calls |

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `Missing Clerk publishable key (runtimeConfig.public.clerkPublishableKey)` | `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY` not set | Set the publishable key and restart |
| `Missing Clerk secret key (runtimeConfig.clerkSecretKey)` | `NUXT_CLERK_SECRET_KEY` not set | Set the secret key (server-only) and restart |
| `Refusing to start with Clerk test publishable key in production` | `pk_test_...` used in `NODE_ENV=production` | Use `pk_live_...` keys in production |
| `Refusing to start with Clerk test secret key in production` | `sk_test_...` used in `NODE_ENV=production` | Use `sk_live_...` keys in production |
| `Configured provider "clerk" expects package "or3-provider-clerk", but it is not installed.` | `AUTH_PROVIDER=clerk` set but package missing | Install `or3-provider-clerk` or change `AUTH_PROVIDER` |
| Session rejected despite a valid Clerk login | User's primary email is missing or its Clerk verification status is not `verified` | Verify the primary email in the Clerk dashboard / via the user profile |
| `[token-broker:clerk] Empty token returned` | JWT template name is wrong or has no claims | Check the template name in the Clerk dashboard matches the provider's request |
| Client shows signed out state after every reload | Stale `or3:server-route-available` / session caches | Clear localStorage caches and reload |

## Development

```bash
bun run test                # Run tests
bun run type-check          # TypeScript check
bun run type-check:standalone  # Standalone tsconfig typecheck
bun run build               # Build nuxt module
```

Both TypeScript checks use explicit host contracts and installed dependencies;
they do not require a sibling OR3 Chat checkout or generated host Nuxt types.


### Testing local changes in OR3 Chat

With this repository beside `or3-chat`, run `bun install` here once, then
`bun run dev:ssr` from Chat. Chat's dev wrapper rebuilds the local provider and
prints its selected path; restart it after provider edits. Missing repositories
or failed builds fall back to installed packages with a warning.
`OR3_LOCAL_PROVIDERS=false` disables local selection. Production builds use the
installed package, so local development does not publish these changes.

Manual runs of **Publish npm package** qualify the selected revision. To
publish the qualified tarball, push a `v<version>` tag matching `package.json`.

### Local dependency maintenance

Use the pinned Bun version and `bun install --frozen-lockfile`. The development
toolchain overrides `tar` to 8.1.12 for security fixes. The prepare script
applies a compatibility patch to `@mapbox/node-pre-gyp` 2.0.3 for promise-based
archive creation and stream extraction. Keep the override, patch and prepare
step together until the upstream dependency supports a patched tar release.
After changing them, verify a clean install, build, tests and a packed install
in OR3 Chat. The host manages its own transitive dependency fixes.
