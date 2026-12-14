import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

/**
 * Tests de integración de la allowlist de CORS (spec production-http-security).
 * Usan `/api/v1/me` (sin token responde 401) y `/health` para no depender de
 * una base de datos: el limitador de tasa corre antes del routing, así que
 * cuenta igual los requests que terminan en 401.
 */

const ALLOWED = 'http://localhost:5173';
const OTHER = 'http://evil.example';

function appWith(origins: readonly string[], rateLimitMax = 1000) {
  return createApp({
    corsConfig: { CORS_ORIGINS: origins },
    rateLimitConfig: { RATE_LIMIT_MAX: rateLimitMax, RATE_LIMIT_WINDOW_MIN: 15 },
  });
}

function preflight(app: ReturnType<typeof createApp>, origin: string, path = '/api/v1/me') {
  return request(app)
    .options(path)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'GET')
    .set('Access-Control-Request-Headers', 'authorization');
}

describe('CORS allowlist (integration)', () => {
  it('allows a listed origin and varies the response on Origin', async () => {
    const response = await request(appWith([ALLOWED])).get('/health').set('Origin', ALLOWED);

    expect(response.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(response.headers['vary']).toMatch(/Origin/i);
  });

  it('does not allow an origin that is not listed', async () => {
    const response = await request(appWith([ALLOWED])).get('/health').set('Origin', OTHER);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('emits no CORS header at all when the allowlist is empty', async () => {
    const app = appWith([]);

    const simple = await request(app).get('/health').set('Origin', ALLOWED);
    const preflighted = await preflight(app, ALLOWED);

    expect(simple.headers['access-control-allow-origin']).toBeUndefined();
    expect(preflighted.headers['access-control-allow-origin']).toBeUndefined();
    expect(preflighted.headers['access-control-allow-methods']).toBeUndefined();
  });

  it('answers a preflight from an allowed origin with 204, without a token', async () => {
    const response = await preflight(appWith([ALLOWED]), ALLOWED);

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(response.headers['access-control-allow-methods']).toContain('GET');
    expect(response.headers['access-control-allow-headers']).toMatch(/authorization/i);
    expect(response.headers['access-control-max-age']).toBe('600');
  });

  it('does not grant a preflight from an origin that is not listed', async () => {
    const response = await preflight(appWith([ALLOWED]), OTHER);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not consume rate-limit budget on preflight requests', async () => {
    const app = appWith([ALLOWED], 2);

    for (let i = 0; i < 5; i += 1) {
      const response = await preflight(app, ALLOWED);
      expect(response.status).toBe(204);
    }

    // El presupuesto (2) sigue intacto: los dos primeros requests reales
    // llegan a `requireAuth` (401) y recién el tercero es limitado.
    const first = await request(app).get('/api/v1/me').set('Origin', ALLOWED);
    const second = await request(app).get('/api/v1/me').set('Origin', ALLOWED);
    const third = await request(app).get('/api/v1/me').set('Origin', ALLOWED);

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(third.status).toBe(429);
  });

  it('carries the CORS headers on 401 and 429 error responses from an allowed origin', async () => {
    const app = appWith([ALLOWED], 1);

    const unauthenticated = await request(app).get('/api/v1/me').set('Origin', ALLOWED);
    const limited = await request(app).get('/api/v1/me').set('Origin', ALLOWED);

    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['access-control-allow-origin']).toBe(ALLOWED);
  });

  it('never emits Access-Control-Allow-Credentials', async () => {
    const app = appWith([ALLOWED]);

    const simple = await request(app).get('/health').set('Origin', ALLOWED);
    const preflighted = await preflight(app, ALLOWED);

    expect(simple.headers['access-control-allow-credentials']).toBeUndefined();
    expect(preflighted.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('exposes X-Request-Id, Retry-After and the RateLimit-* headers to the frontend', async () => {
    const response = await request(appWith([ALLOWED])).get('/health').set('Origin', ALLOWED);

    const exposed = response.headers['access-control-expose-headers'] ?? '';
    for (const header of [
      'X-Request-Id',
      'Retry-After',
      'RateLimit-Policy',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
    ]) {
      expect(exposed).toContain(header);
    }
  });

  it('exposes the RateLimit-* headers on a real /api response, so the exposed names match the emitted ones', async () => {
    const response = await request(appWith([ALLOWED]))
      .get('/api/v1/me')
      .set('Origin', ALLOWED);

    expect(response.headers['ratelimit-limit']).toBeDefined();
    expect(response.headers['ratelimit-remaining']).toBeDefined();
    expect(response.headers['ratelimit-reset']).toBeDefined();
    expect(response.headers['ratelimit-policy']).toBeDefined();
  });
});
