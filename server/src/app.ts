import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { requireAuth } from './auth/requireAuth';
import { authRoutes } from './auth/routes';
import { env } from './config/env';
import { documentRoutes, workspaceDocumentRoutes } from './documents/routes';
import { notFound } from './lib/httpError';
import { documentShareRoutes, shareRoutes } from './share/routes';
import { logger } from './lib/logger';
import { redis } from './lib/redis';
import { errorHandler } from './middleware/errorHandler';
import { workspaceRoutes } from './workspaces/routes';

/** Builds the app without listening, so tests can use it. Redis must already be connected. */
export function createApp(): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(pinoHttp({ logger }));
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    const up = (p: Promise<unknown>) => p.then(() => true).catch(() => false);
    const [mongo, cache] = await Promise.all([
      up(mongoose.connection.db?.command({ ping: 1 }) ?? Promise.reject(new Error('no db'))),
      up(redis.ping()),
    ]);
    res.status(mongo && cache ? 200 : 503).json({ mongo, redis: cache });
  });

  app.use('/api/auth', authRoutes());
  // Everything below needs a signed-in user.
  app.use('/api', requireAuth);
  app.use('/api/workspaces', workspaceDocumentRoutes, workspaceRoutes);
  app.use('/api/documents', documentShareRoutes, documentRoutes);
  app.use('/api/share', shareRoutes);
  app.use(() => {
    throw notFound('Route');
  });
  app.use(errorHandler);
  return app;
}
