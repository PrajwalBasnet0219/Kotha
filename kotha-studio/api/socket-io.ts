// Optional legacy Socket.IO entry for co-op rooms; the main app uses shared
// Mongo + HTTP polling (api/index.ts + collabHttp) and needs no pub/sub shim.
import { createServer } from 'node:http';
import { attachCollab } from '../server/src/realtime/collab';

const server = createServer();
attachCollab(server);

// Mounted at /api/socket-io while Socket.IO listens on /collab; normalise the prefix.
server.prependListener('upgrade', (req) => {
  if (!req.url || !req.url.startsWith('/api/socket-io')) return;
  const rest = req.url.slice('/api/socket-io'.length);
  req.url = rest.startsWith('/collab')
    ? rest
    : `/collab${rest.startsWith('/') ? rest : `/${rest}`}`;
});

export default server;
