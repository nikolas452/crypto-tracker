import cors from 'cors';
import type { RequestHandler } from 'express';
import type { Config } from '../config/env.js';

/**
 * Middleware de CORS (spec production-http-security, requisito "CORS
 * allowlist"). Permite que un frontend en otro origen llame a la API desde un
 * navegador, pero solo desde los orígenes listados en `CORS_ORIGINS`.
 *
 * Con la lista vacía devuelve un pass-through que no toca la respuesta: no se
 * emite ningún header CORS y el comportamiento es idéntico al de una app sin
 * este middleware.
 *
 * Se monta antes del limitador de tasa y de `requireAuth` (ver el orden en
 * `src/app.ts`) por dos razones: el preflight `OPTIONS` se responde sin token
 * y sin consumir presupuesto, y los headers quedan puestos en `res` cuando el
 * manejador de errores renderiza un 401/404/429/500, de modo que el frontend
 * puede leer el body de error estándar en lugar de ver un fallo de red opaco.
 */

const ALLOWED_METHODS = ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'];

// `Authorization` lleva el ID token de Firebase; `X-Request-Id` es el header
// que `requestId` acepta de entrada.
const ALLOWED_HEADERS = ['Authorization', 'Content-Type', 'X-Request-Id'];

// Sin esto el navegador oculta estos headers al código del frontend. Los
// `RateLimit-*` son los del modo `draft-6` de express-rate-limit
// (`standardHeaders: true`, ver `rateLimiter.ts`).
const EXPOSED_HEADERS = [
  'X-Request-Id',
  'Retry-After',
  'RateLimit-Policy',
  'RateLimit-Limit',
  'RateLimit-Remaining',
  'RateLimit-Reset',
];

// Segundos que el navegador puede cachear un preflight (10 minutos).
const PREFLIGHT_MAX_AGE_SECONDS = 600;

export function createCors(config: Pick<Config, 'CORS_ORIGINS'>): RequestHandler {
  if (config.CORS_ORIGINS.length === 0) {
    return (_req, _res, next) => {
      next();
    };
  }

  return cors({
    // `cors` compara cada entrada del arreglo contra el header `Origin` de
    // forma exacta y agrega `Vary: Origin`. Un origen no listado simplemente
    // no recibe `Access-Control-Allow-Origin`.
    origin: [...config.CORS_ORIGINS],
    methods: ALLOWED_METHODS,
    allowedHeaders: ALLOWED_HEADERS,
    exposedHeaders: EXPOSED_HEADERS,
    // La autenticación es un Bearer token en `Authorization`, no cookies:
    // nunca se emite `Access-Control-Allow-Credentials`.
    credentials: false,
    maxAge: PREFLIGHT_MAX_AGE_SECONDS,
  });
}
