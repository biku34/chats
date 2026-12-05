import mongoose from 'mongoose';
import { env } from './config/env';

// Kept on globalThis so warm function instances and dev reloads reuse one connection.
const cache = globalThis as unknown as { chatsDb?: Promise<typeof mongoose> };

export function connectDb() {
  cache.chatsDb ??= mongoose
    .connect(env.MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 })
    .catch((err) => {
      cache.chatsDb = undefined;
      throw err;
    });
  return cache.chatsDb;
}
