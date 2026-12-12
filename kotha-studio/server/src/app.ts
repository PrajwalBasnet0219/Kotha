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
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  // Keep the 3D/font assets working without loosening scripts. Inline styles
  // are required by React style props; inline scripts are never allowed.
  const wsOrigins = corsOrigins
    .map((origin) => origin.replace(/^http/, 'ws'))
    .filter((origin, index, list) => list.indexOf(origin) === index);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          formAction: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'", ...corsOrigins, ...wsOrigins],
          workerSrc: ["'self'", 'blob:'],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '12mb' }));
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

  // A single-service host can serve the built client too. Vercel serves it
  // from the CDN, so this only matters for self-hosted or local runs.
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
