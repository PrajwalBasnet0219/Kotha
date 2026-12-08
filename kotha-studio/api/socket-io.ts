// Optional legacy Vercel WebSocket entry for live co-op rooms. The main app
// uses shared MongoDB + HTTP polling (api/index.ts + collabHttp); explicitly
// mounting this shim also requires shared pub/sub across function instances.
import { createServer } from 'node:http';
import { attachCollab } from '../server/src/realtime/collab';

const server = createServer();
attachCollab(server);

// The function is mounted at /api/socket-io while Socket.IO listens on
// /collab; normalise whichever prefix arrives.
server.prependListener('upgrade', (req) => {
  if (!req.url || !req.url.startsWith('/api/socket-io')) return;
  const rest = req.url.slice('/api/socket-io'.length);
  req.url = rest.startsWith('/collab')
    ? rest
    : `/collab${rest.startsWith('/') ? rest : `/${rest}`}`;
});

export default server;
