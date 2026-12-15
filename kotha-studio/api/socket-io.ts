// Legacy socket entry stuff.
import { createServer } from 'node:http';
import { attachCollab } from '../server/src/realtime/collab';

const server = createServer();
attachCollab(server);

// Socket prefix fix stuff.
server.prependListener('upgrade', (req) => {
  if (!req.url || !req.url.startsWith('/api/socket-io')) return;
  const rest = req.url.slice('/api/socket-io'.length);
  req.url = rest.startsWith('/collab')
    ? rest
    : `/collab${rest.startsWith('/') ? rest : `/${rest}`}`;
});

export default server;
