// Vercel WebSocket entry for live co-op. Vercel Functions can keep a
// WebSocket connection open; the client points at /api/socket-io/collab.
// Room scenes live in this instance's memory, so a reconnect may land on a
// fresh room and the host's next save restores the drawing.
import { createServer } from 'node:http';
import { attachCollab } from '../server/src/realtime/collab';

const server = createServer();
attachCollab(server);

// Vercel mounts this file at /api/socket-io. Depending on the deployment, the
// upgrade path may arrive with that prefix intact, or as the bare function
// path with the subpath already consumed. Normalise both to /collab before
// the relay sees the request.
server.prependListener('upgrade', (req) => {
  if (!req.url || !req.url.startsWith('/api/socket-io')) return;
  const rest = req.url.slice('/api/socket-io'.length);
  req.url = rest.startsWith('/collab')
    ? rest
    : `/collab${rest.startsWith('/') ? rest : `/${rest}`}`;
});

export default server;
