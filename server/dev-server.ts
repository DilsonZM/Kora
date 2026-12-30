/**
 * Servidor de desarrollo local con Bun.
 * Ejecuta la misma app Hono en el puerto API_PORT (8787 por defecto)
 * y sirve /api/* para el proxy de Vite.
 */
import { createApiApp } from './app';

const port = Number(process.env.API_PORT ?? 8787);
const app = createApiApp();

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(`[kora-api] Escuchando en http://localhost:${server.port}`);
