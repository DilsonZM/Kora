/**
 * Adaptador Vercel Function: todas las rutas /api/* pasan por aquí.
 * Compatible con el runtime Edge (Web Standard Request/Response).
 */
import { handle } from 'hono/vercel';
import { createApiApp } from '../server/app';

export const config = {
  runtime: 'edge',
};

const app = createApiApp();

export default handle(app);
