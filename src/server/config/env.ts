import { z } from 'zod';

const secret = (name: string) => z.string({ error: `${name} is missing` }).min(32, `${name} must be at least 32 characters`);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string({ error: 'MONGODB_URI is missing' }).min(1),
  JWT_SECRET: secret('JWT_SECRET'),
  JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
  CLOUDINARY_CLOUD_NAME: z.string().default(''),
  CLOUDINARY_API_KEY: z.string().default(''),
  CLOUDINARY_API_SECRET: z.string().default(''),
  /** The product's own folder in Cloudinary; everything SAM uploads goes under it. */
  CLOUDINARY_FOLDER: z.string().regex(/^[\w-]+(\/[\w-]+)*$/).default('sam'),
  APP_URL: z.string().default(''),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().default(''),
  CRON_SECRET: z.string().default(''),
  /** Upstash Redis: shared rate limits and instant live updates across server instances. */
  UPSTASH_REDIS_REST_URL: z.string().default(''),
  UPSTASH_REDIS_REST_TOKEN: z.string().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Taken from configuration, never from request headers, so invite links cannot be spoofed. */
export const appUrl = (
  env.APP_URL ||
  (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000')
).replace(/\/$/, '');
