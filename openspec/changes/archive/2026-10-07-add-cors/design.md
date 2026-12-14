## Context

`createApp()` in `src/app.ts` builds the middleware stack in a documented, fixed order: trust proxy → `requestId` → request logger → `helmet` → JSON body parser → health → OpenAPI → global rate limiter (mounted on `/api`) → application routes → 404 → centralized error handler. No CORS middleware exists, and the stage 0 requirements record that as intentional ("no frontend").

Facts about the API that shape the design:

- Authentication is a Firebase ID token sent as `Authorization: Bearer …`. There are no cookies. A request carrying `Authorization` is never a "simple" cross-origin request, so the browser sends a preflight `OPTIONS` first.
- The routes use `GET`, `POST`, `PATCH` and `DELETE`; none uses `PUT`.
- The global rate limiter is mounted on `/api`, and a rejection becomes a `RateLimitedError` rendered by the centralized error handler as `429` with `error.code: "RATE_LIMITED"`. It emits the standard `RateLimit-*` headers (`standardHeaders: true`, legacy headers off) and `Retry-After`.
- `requestId` sets the `X-Request-Id` response header on every response.
- `src/config/env.ts` validates configuration with zod at startup and fails fast.
- The same host serves `/api/v1/admin/*`.

The `deploy-render` change, still unimplemented (0 tasks done), currently requires that CORS stay disabled. This change supersedes that requirement.

## Goals / Non-Goals

**Goals:**

- Let a browser frontend on an explicitly configured origin call the API, including authenticated calls.
- Keep the default safe: with no configuration, behavior is identical to today.
- Make failures readable by the frontend: a `429` or `401` from an allowed origin must carry CORS headers.
- Keep preflight cheap: no authentication, no rate-limit budget consumed.

**Non-Goals:**

- Cookie or session based cross-origin auth (`Access-Control-Allow-Credentials`).
- Per-route or per-environment origin policies; a single global allowlist is enough.
- Wildcard origins and origin patterns (for example `https://*.example.com`).
- Choosing or provisioning the frontend's production domain.
- Changing the rate limiter, `helmet` configuration or any endpoint contract.

## Decisions

### Allowlist from the environment, default disabled

`CORS_ORIGINS` is a comma-separated list parsed into a readonly array of origins. Empty or absent means the middleware is not mounted at all, so no header changes and no extra work per request.

*Alternatives:* `*` would technically work because the API uses no cookies, but this API exposes `/admin` on the same host and `*` removes any server-side statement about who may call it from a browser. A hardcoded list would need a code change per environment. Enabled-by-default for `localhost` in development was rejected to avoid a production-versus-development behavior gap; development sets the variable in `.env` instead.

### Validate strictly and fail fast

Each entry is trimmed and must satisfy `new URL(entry).origin === entry`, which rejects paths, trailing slashes, missing schemes and query strings. `*` is rejected explicitly with a clear message. Invalid configuration aborts startup like every other `env.ts` error.

*Alternative:* silently normalizing (stripping a trailing slash) was rejected: the browser compares the `Origin` header byte for byte, and a normalized-but-different value hides a misconfiguration rather than surfacing it.

### Use the `cors` package

`cors` handles preflight (`204`), `Vary: Origin`, method and header reflection rules and `Access-Control-Expose-Headers`, and it works with Express 5. The dependency is pinned to an exact version like the rest of the runtime dependencies.

*Alternative:* about thirty hand-written lines avoid a dependency, but they re-implement `Vary: Origin` and preflight edge cases that are easy to get subtly wrong. For a security-adjacent behavior, the maintained library is the better trade.

Options passed to it:

| Option | Value | Why |
|---|---|---|
| `origin` | function checking the allowlist | disallowed origins get no `Access-Control-Allow-Origin`, rather than an error response |
| `methods` | `GET, HEAD, POST, PATCH, DELETE` | the verbs the API actually uses; `PUT` is not used |
| `allowedHeaders` | `Authorization, Content-Type, X-Request-Id` | the request headers a client sends (the API accepts an incoming `X-Request-Id`) |
| `exposedHeaders` | `X-Request-Id, Retry-After, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, RateLimit-Policy` | otherwise the browser hides them from frontend code |
| `credentials` | `false` | no cookies; avoids the `Access-Control-Allow-Credentials` header entirely |
| `maxAge` | `600` | lets browsers cache a preflight for ten minutes, cutting `OPTIONS` traffic |

The exact `RateLimit-*` header names are confirmed against `express-rate-limit`'s output during implementation.

### Mount position: after the logger, before `helmet` and the rate limiter

The middleware goes immediately after the request logger. Placed there:

- a preflight `OPTIONS` is answered before the rate limiter, so it consumes no budget, and before `requireAuth`, so it needs no token;
- headers set on `res` early are still present when the error handler later renders a `429`, `401`, `404` or `500`, so the frontend can read the project's standard error body;
- the request logger still records preflights, which keeps CORS problems diagnosable from logs.

*Alternative:* mounting after the rate limiter is the most common mistake: preflights burn the per-IP budget and a `429` reaches the browser without CORS headers, which appears to the frontend as an opaque network failure instead of `RATE_LIMITED`.

The "fixed middleware order" doc comment on `createApp` is updated to include this step.

### Supersede the `deploy-render` requirement instead of modifying it

`production-http-security` does not exist in `openspec/specs/` yet; `deploy-render` creates it on archive. A `MODIFIED` delta against it is impossible until then. Instead, `deploy-render` drops its "CORS remains disabled" requirement and this change contributes an `ADDED` "CORS allowlist" requirement to the same capability. The requirement names differ, so the two changes archive cleanly in either order and the resulting spec has a single, consistent CORS statement.

*Alternative:* sequencing this change after `deploy-render` is archived would work but blocks local frontend development behind a 56-task change that has not started.

## Risks / Trade-offs

- **Wrong origin string (scheme, port or trailing slash) → browser blocks requests** → strict validation fails startup and identifies the offending entry by position (for example `CORS_ORIGINS.1`); the manual `curl` preflight check is documented in the tasks.
- **Misconfigured production value silently leaves CORS off → frontend works locally but not deployed** → the safe default is intentional; the verification step includes an end-to-end check against the deployed API once a frontend origin exists.
- **A permissive future change (`*`, or enabling credentials) widens exposure of `/admin`** → `*` is rejected by validation and `credentials: false` is a spec requirement, so loosening either needs an explicit spec change.
- **CORS is not access control** → it only instructs browsers. `requireAuth` and `requireRole('admin')` remain the actual protection; non-browser clients ignore CORS entirely. Nothing here weakens or replaces them.
- **Extra dependency → supply-chain surface** → mitigated by an exact version pin and the package's small footprint and wide use.
- **`deploy-render` artifacts edited while that change is unstarted → drift if someone has local edits** → the edits are removals of a single requirement and its mentions, and are validated with `openspec validate` on both changes.

## Migration Plan

1. Edit the `deploy-render` artifacts to drop the "CORS remains disabled" requirement and its mentions; validate both changes.
2. Implement behind the empty default: with `CORS_ORIGINS` unset, behavior is unchanged, so deploying the code is safe before any frontend exists.
3. Set `CORS_ORIGINS` in the local `.env` (for example `http://localhost:5173`) for frontend development, and in the deployment environment once the frontend's domain is known.
4. Rollback: unset `CORS_ORIGINS` (restores today's behavior) or revert the change; no data or contract is affected.

## Open Questions

- The frontend's production domain is unknown. The allowlist handles it without code changes, but it must be added to the deployment environment when known.
