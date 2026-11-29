import type { Env } from './config/env.js';

/** Configuration minimale pour les tests. */
export const testEnv: Env = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 0,
  LOG_LEVEL: 'silent',
  WEB_ORIGIN: 'http://localhost:5173',
};
