## Purpose

This capability defines the HTTP hardening contract of the public API in production: which browser origins may call it (CORS allowlist) and the guarantees around preflight, error responses and exposed headers. Further hardening requirements (HSTS, retained rate limits, stack-free errors, admin IP diagnostic) are contributed by the `deploy-render` change.

## Requirements

### Requirement: CORS allowlist

The system SHALL accept cross-origin browser requests only from origins listed in the `CORS_ORIGINS` environment variable, a comma-separated list of origins. When `CORS_ORIGINS` is empty or absent, the system SHALL NOT emit any CORS response header.

#### Scenario: A listed origin is allowed

- **WHEN** a request carries an `Origin` header equal to one of the configured origins
- **THEN** the response includes `Access-Control-Allow-Origin` with that exact origin
- **AND** the response includes `Vary: Origin`

#### Scenario: An unlisted origin is not allowed

- **WHEN** a request carries an `Origin` header that is not in the configured list
- **THEN** the response carries no `Access-Control-Allow-Origin` header

#### Scenario: CORS is disabled by default

- **WHEN** `CORS_ORIGINS` is empty or absent and a request carries any `Origin` header
- **THEN** the response carries no `Access-Control-Allow-Origin` header

### Requirement: CORS configuration is validated at startup

The system SHALL validate `CORS_ORIGINS` at startup and SHALL refuse to start when any entry is not a bare origin (scheme, host and optional port, with no path, query or trailing slash) or is the wildcard `*`.

#### Scenario: A malformed origin aborts startup

- **WHEN** `CORS_ORIGINS` contains an entry with a path or a trailing slash, such as `https://app.example.com/`
- **THEN** startup fails with a configuration error that identifies the offending entry by its position (for example `CORS_ORIGINS.0`) without echoing its value

#### Scenario: The wildcard is rejected

- **WHEN** `CORS_ORIGINS` contains `*`
- **THEN** startup fails with a configuration error

#### Scenario: Whitespace around entries is ignored

- **WHEN** `CORS_ORIGINS` is `http://localhost:5173, https://app.example.com`
- **THEN** both origins are accepted as written, without the surrounding whitespace

### Requirement: Preflight requests bypass authentication and rate limiting

The system SHALL answer a CORS preflight (`OPTIONS`) request from an allowed origin with status 204 and the permitted methods and headers, without requiring authentication and without consuming rate-limit budget.

#### Scenario: Preflight succeeds without a token

- **WHEN** an allowed origin sends `OPTIONS /api/v1/me` with `Access-Control-Request-Method: GET` and `Access-Control-Request-Headers: authorization`
- **THEN** the response is 204
- **AND** it includes `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` covering `Authorization`

#### Scenario: Preflight does not consume rate-limit budget

- **WHEN** an allowed origin sends preflight requests to an `/api` path
- **THEN** the remaining budget reported by the global rate limiter is unchanged

### Requirement: Error responses carry CORS headers

The system SHALL include the CORS response headers on error responses to requests from an allowed origin, so that the browser exposes the project's standard error body to the frontend.

#### Scenario: A rate-limited response is readable by the frontend

- **WHEN** an allowed origin exceeds the global rate limit
- **THEN** the response is 429 with `error.code: "RATE_LIMITED"`
- **AND** it includes `Access-Control-Allow-Origin` with that origin

#### Scenario: An unauthenticated response is readable by the frontend

- **WHEN** an allowed origin calls an authenticated endpoint without a token
- **THEN** the response is 401
- **AND** it includes `Access-Control-Allow-Origin` with that origin

### Requirement: No credentialed CORS

The system SHALL NOT emit `Access-Control-Allow-Credentials`, because authentication uses a bearer token in the `Authorization` header and not cookies.

#### Scenario: Credentials are never allowed

- **WHEN** an allowed origin makes any cross-origin request
- **THEN** the response carries no `Access-Control-Allow-Credentials` header

### Requirement: Response headers needed by the frontend are exposed

The system SHALL expose `X-Request-Id`, `Retry-After` and the `RateLimit-*` response headers to cross-origin frontend code through `Access-Control-Expose-Headers`.

#### Scenario: Request id is readable cross-origin

- **WHEN** an allowed origin makes a request
- **THEN** `Access-Control-Expose-Headers` lists `X-Request-Id`
