import type { Server } from 'node:http';
import { app } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { connectDb, disconnectDb } from './db';
import { attachCollab } from './realtime/collab';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  await connectDb();

  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'kotha api listening');
  });

  attachCollab(server);

  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');

    const forced = setTimeout(() => {
      logger.error('graceful shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forced.unref();

    server.close((closeErr) => {
      void (async () => {
        try {
          await disconnectDb();
          if (closeErr && (closeErr as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') {
            logger.error({ err: closeErr }, 'http server close failed');
            process.exit(1);
          }
          logger.info('shutdown complete');
          process.exit(0);
        } catch (err) {
          logger.error({ err }, 'shutdown failed');
          process.exit(1);
        }
      })();
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // A stray rejected promise or throw must not leave a half-broken process
  // serving traffic. Log it, then run the same graceful shutdown path.
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled promise rejection');
    shutdown('SIGTERM');
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception');
    shutdown('SIGTERM');
  });
}

main().catch((err: unknown) => {
  logger.error({ err }, 'failed to start server');
  process.exit(1);
});
