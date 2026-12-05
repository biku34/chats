import type { NextApiRequest, NextApiResponse } from 'next';

// The whole REST API is one function. Express reads the body and writes the response itself.
export const config = { api: { bodyParser: false, externalResolver: true }, maxDuration: 60 };

let ready: Promise<(req: NextApiRequest, res: NextApiResponse) => void> | undefined;

// Loaded on first request, so builds do not need runtime secrets.
async function load() {
  const [{ createApp }, { connectDb }] = await Promise.all([import('@/server/app'), import('@/server/db')]);
  await connectDb();
  const app = createApp();
  return (req: NextApiRequest, res: NextApiResponse) => void app(req as never, res as never);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    ready ??= load();
    (await ready)(req, res);
  } catch (err) {
    ready = undefined;
    console.error(err);
    res.status(503).json({ error: { code: 'UNAVAILABLE', message: 'The server is not configured or cannot reach the database' } });
  }
}
