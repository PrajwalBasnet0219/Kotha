// Vercel serverless entry. Every /api/* request is rewritten here (see
// vercel.json) and handed to the same Express app that runs on a normal
// server. The Mongo connection is opened once per warm function instance and
// reused. Live co-op rooms use shared MongoDB + membership-checked HTTP
// endpoints in server/src/routes/collabHttp.ts (Vercel-compatible polling).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from '../server/src/app';
import { connectDb } from '../server/src/db';

let ready: Promise<unknown> | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!ready) {
    ready = connectDb().catch((err: unknown) => {
      ready = null; // let the next request retry
      throw err;
    });
  }
  try {
    await ready;
  } catch {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'DB_UNAVAILABLE', message: 'The database is not reachable right now.' } }));
    return;
  }
  (app as unknown as (a: IncomingMessage, b: ServerResponse) => void)(req, res);
}
