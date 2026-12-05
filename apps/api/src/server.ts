import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { env } from './config/env';
import { schedulePurge } from './jobs/purge';
import { logger } from './lib/logger';
import { attachSockets } from './sockets';

async function main() {
  await mongoose.connect(env.MONGODB_URI);
  const http = createServer(createApp());
  const io = attachSockets(http);
  schedulePurge();
  http.listen(env.PORT, () => logger.info(`API listening on :${env.PORT}`));

  const shutdown = () => {
    io.close(() => void mongoose.disconnect().then(() => process.exit(0)));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
