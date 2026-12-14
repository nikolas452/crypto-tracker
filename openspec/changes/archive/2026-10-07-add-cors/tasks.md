## 1. Supersede the `deploy-render` CORS requirement

- [x] 1.1 In `openspec/changes/deploy-render/specs/production-http-security/spec.md`, remove the "CORS remains disabled" requirement and its scenario
- [x] 1.2 In `openspec/changes/deploy-render/tasks.md`, reduce task 6.2 to confirming that both rate limiters stay active
- [x] 1.3 In `openspec/changes/deploy-render/proposal.md`, remove "CORS still disabled" from What Changes and "CORS remaining disabled" from the `production-http-security` capability description
- [x] 1.4 In `requerimientos/08-etapa-7-deploy-render.md`, replace "CORS sigue deshabilitado" with a reference to the CORS allowlist
- [x] 1.5 In `requerimientos/01-etapa-0-setup-base.md`, replace the "no CORS" decision with the allowlist decision and the reason it changed
- [x] 1.6 Run `openspec validate deploy-render` and `openspec validate add-cors`; both pass with no contradictory CORS requirement

## 2. Dependency and configuration

- [x] 2.1 Add `cors` and `@types/cors` to `package.json` with exact pinned versions, consistent with the other runtime dependencies, and confirm `cors` works with the pinned Express 5
- [x] 2.2 Add `CORS_ORIGINS` to the zod schema in `src/config/env.ts`: optional string, split on commas, trimmed, empty entries dropped
- [x] 2.3 Validate each entry with `new URL(entry).origin === entry` and reject `*`, with an error that identifies the position of the offending entry (for example `CORS_ORIGINS.1`) and never echoes its value, as `parseEnv` does for every variable; startup fails like any other configuration error
- [x] 2.4 Add `CORS_ORIGINS` to the `Config` type as a readonly array of strings, defaulting to an empty array
- [x] 2.5 Document `CORS_ORIGINS` in `.env.example`, including the local frontend example `http://localhost:5173`

## 3. Middleware

- [x] 3.1 Create `src/middlewares/cors.ts` exporting `createCors(config)`, which returns no middleware (or a pass-through) when the allowlist is empty
- [x] 3.2 Configure `cors` with an origin allowlist function, methods `GET, HEAD, POST, PATCH, DELETE`, allowed headers `Authorization, Content-Type, X-Request-Id`, `credentials: false` and `maxAge: 600`
- [x] 3.3 Set `exposedHeaders` to `X-Request-Id`, `Retry-After` and the `RateLimit-*` headers; confirm the exact `RateLimit-*` names against `express-rate-limit`'s real output
- [x] 3.4 Mount the middleware in `src/app.ts` immediately after the request logger and before `helmet`, the global rate limiter and authentication
- [x] 3.5 Update the "fixed middleware order" doc comment on `createApp` in `src/app.ts` to include the CORS step
- [x] 3.6 Add the `CORS_ORIGINS`-driven config override to `CreateAppDeps` (test-only, same pattern as `rateLimitConfig`) so integration tests can exercise an allowlist without mutating `process.env`

## 4. Tests

- [x] 4.1 Unit tests for `CORS_ORIGINS` parsing: empty and absent give an empty list, whitespace is trimmed, multiple origins are kept in order
- [x] 4.2 Unit tests for rejection: trailing slash, path, missing scheme and `*` each fail with an error that identifies the entry by position without echoing its value
- [x] 4.3 Integration test: a listed origin receives `Access-Control-Allow-Origin` with that origin and `Vary: Origin`
- [x] 4.4 Integration test: an unlisted origin receives no `Access-Control-Allow-Origin`
- [x] 4.5 Integration test: with an empty allowlist, no CORS header is emitted for any origin
- [x] 4.6 Integration test: a preflight `OPTIONS /api/v1/me` from an allowed origin returns 204 without a token and lists `Authorization` in the allowed headers
- [x] 4.7 Integration test: preflight requests do not decrement the global rate-limit budget
- [x] 4.8 Integration test: a `429 RATE_LIMITED` and a `401` from an allowed origin both carry `Access-Control-Allow-Origin`
- [x] 4.9 Integration test: `Access-Control-Allow-Credentials` is never present
- [x] 4.10 Integration test: `Access-Control-Expose-Headers` lists `X-Request-Id`
- [x] 4.11 All new test files carry a short Spanish header comment describing what they cover, per the project conventions

## 5. Verification

- [x] 5.1 Run `npm run typecheck`, `npm run lint` and `npm test`; all pass
- [x] 5.2 Manual: with `CORS_ORIGINS=http://localhost:5173`, run `curl -i -X OPTIONS -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: authorization" http://localhost:3000/api/v1/me` and confirm a 204 with the CORS headers
- [x] 5.3 Manual: repeat the preflight with `Origin: http://evil.example` and confirm there is no `Access-Control-Allow-Origin`
- [x] 5.4 Confirm the server refuses to start with `CORS_ORIGINS=*`
- [x] 5.5 Run `openspec validate add-cors` one final time
