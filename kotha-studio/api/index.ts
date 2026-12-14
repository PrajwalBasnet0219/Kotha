// Vercel serverless entry (see vercel.json). One Mongo connection is reused per
// warm instance; co-op rooms use shared Mongo + HTTP polling (collabHttp).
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
