import express from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import pinoHttp from 'pino-http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { corsOrigins, env } from './config/env';
import { logger } from './config/logger';
import { errorHandler, notFoundHandler } from './middleware/error';
import { globalLimiter } from './middleware/rateLimit';
import { requestId } from './middleware/requestId';
import { apiRouter } from './routes';

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Same-origin and server-to-server requests have no Origin header.
    if (!origin || corsOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id'],
  maxAge: 24 * 60 * 60,
};

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestId);
  // The client loads Google Fonts and inline SVG data URLs, so the strict
  // default CSP would break the published sheet. Keep the other helmet guards.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());
  // Strips `$`/`.` operators from user input before it can reach Mongo.
  app.use(mongoSanitize());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).id,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );
  app.use(globalLimiter);

  app.use('/api', apiRouter);
  // The client build and older env examples address the API as /api/v1.
  // Keep both prefixes so a deployment does not depend on which one is used.
  app.use('/api/v1', apiRouter);

  // On Render the API and the built client ship as one service. In local dev
  // Vite serves the client, so this block stays out of the way.
  // Serve the built client whenever it exists, not only in production.
  // In local dev Vite serves it; on a full-stack host this serves the SPA.
  const clientDist = path.resolve(__dirname, '../../client/dist');
  const indexFile = path.join(clientDist, 'index.html');
  if (existsSync(indexFile)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(indexFile);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export { env };
