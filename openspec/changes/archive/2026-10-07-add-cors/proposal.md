## Why

The API emits no CORS headers. That was a deliberate choice in stage 0 ("there is no frontend, and CORS is a browser mechanism"), and the in-flight `deploy-render` change freezes it with a requirement that the API must not emit `Access-Control-Allow-Origin`.

That premise no longer holds: a browser frontend served from another origin is planned, and without CORS the browser blocks every call to the API. The fix has to land before the frontend can talk to either a local or a deployed API.

## What Changes

- Add an environment-driven CORS allowlist: `CORS_ORIGINS`, a comma-separated list of origins. When it is empty or absent, CORS stays disabled and no CORS headers are emitted, so nothing changes until an origin is configured.
- Validate `CORS_ORIGINS` at startup and fail fast: every entry must be a bare origin (scheme, host, optional port; no path, no trailing slash), and the wildcard `*` is rejected.
- Mount a CORS middleware early in the stack, after the request logger and **before** `helmet`, the global rate limiter and authentication, so that:
  - preflight `OPTIONS` requests are answered without authentication and without consuming the rate-limit budget;
  - error responses (`401`, `404`, `429 RATE_LIMITED`, `500`) from an allowed origin still carry CORS headers, so the frontend can read the project's standard error body instead of seeing an opaque network error.
- Never emit `Access-Control-Allow-Credentials`: authentication is a Firebase ID token in the `Authorization` header, not cookies.
- Expose the response headers a frontend needs to read: `X-Request-Id`, `Retry-After` and the `RateLimit-*` headers.
- Remove the "CORS remains disabled" requirement from the in-flight `deploy-render` change (its delta spec, proposal, task 6.2 and the stage 7 requirements document), since this change supersedes it.
- Update the stage 0 requirements document, which still records "no CORS".

## Capabilities

### New Capabilities

- `production-http-security`: the HTTP hardening contract. This change adds the **CORS allowlist** requirement to it; `deploy-render` adds the remaining requirements (HSTS, retained rate limits, stack-free errors, admin IP diagnostic). The capability does not yet exist in `openspec/specs/` because `deploy-render` has not been archived, so both changes contribute `ADDED` requirements with distinct names and may be archived in either order.

### Modified Capabilities

None. No requirement in an existing main spec changes. In particular, no main spec records "CORS disabled": the only such requirement lives in the `deploy-render` delta and is removed there.

## Impact

- Adds the `cors` runtime dependency (and `@types/cors`).
- Extends `src/config/env.ts` with `CORS_ORIGINS` parsing and validation, and the `Config` type.
- Adds `src/middlewares/cors.ts` and mounts it in `src/app.ts`, including an update to the "fixed middleware order" documentation comment there.
- Extends `.env.example` with `CORS_ORIGINS`.
- Edits the `deploy-render` change artifacts (`specs/production-http-security/spec.md`, `proposal.md`, `tasks.md`) and the requirements documents `requerimientos/01-etapa-0-setup-base.md` and `requerimientos/08-etapa-7-deploy-render.md`.
- Development setups must set `CORS_ORIGINS` (for example `http://localhost:5173`) to call the API from a local frontend; the production value depends on the frontend's final domain, which is not yet known.
- No change to any endpoint contract, job or data model.
