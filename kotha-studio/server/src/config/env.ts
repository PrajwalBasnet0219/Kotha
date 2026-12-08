import { z } from 'zod';
import dotenv from 'dotenv';

// Read `kotha-studio/server/.env` AND `kotha-studio/.env` (server cwd first).
// Real secrets live here or in the host env, never in git.
dotenv.config({ path: ['.env', '../.env'] });

/**
 * The API refuses to boot with a missing or malformed environment.
 * Fail fast at startup beats a 500 at 2am.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),

  // Prefer MONGO_URI. MONGODB_URI (e.g. from Atlas) is accepted as an alias.
  MONGO_URI: z.string().min(1).optional(),
  MONGODB_URI: z.string().optional().default(''),
  // Separate Atlas DB-user credentials; used to fill an empty/<password>
  // placeholder inside MONGO_URI / MONGODB_URI. Never logged. Secrets stay in
  // `.env` / host env, never in code.
  MONGODB_USERNAME: z.string().optional().default(''),
  MONGODB_PASSWORD: z.string().optional().default(''),

  // Development and test get a throwaway default. Production must provide its
  // own long secret; otherwise a token signed with a public default is forgeable.
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),

  // Number of reverse-proxy hops in front of Express. Env-driven because a
  // hardcoded `1` is wrong behind Cloudflare/Vercel's extra hop.
  TRUST_PROXY: z.string().default('1'),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Kotha Studio <no-reply@kotha.studio>'),
  // Optional HTTPS mail sender (Resend). Works on hosts that block SMTP ports;
  // when present it is tried before SMTP. Free key at resend.com; verify the
  // sender address/domain; paste the key into the host environment.
  RESEND_API_KEY: z.string().optional().default(''),
  // Provider selection. 'auto' = Resend then SMTP fallback; 'resend' = only
  // Resend; 'smtp' = only Gmail SMTP. Default 'auto'.
  MAIL_PROVIDER: z.enum(['auto', 'resend', 'smtp']).default('auto'),

  // 'true' (default) requires a Gmail 6-digit code for sign-up. Set 'false' to
  // create accounts without verification (temporary). NOT a hardcoded secret.
  EMAIL_VERIFICATION_REQUIRED: z
    .string()
    .default('true')
    .transform((v) => !['false', '0', 'no'].includes(v.trim().toLowerCase())),

  KHALTI_SECRET_KEY: z.string().optional().default(''),
  KHALTI_BASE_URL: z.string().url().default('https://dev.khalti.com/api/v2'),
  KHALTI_RETURN_URL: z.string().url().default('http://localhost:5173/checkout/return'),
  KHALTI_WEBSITE_URL: z.string().url().default('http://localhost:5173'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
});

const parsed = schema.safeParse(process.env);

function failConfig(issues: string[]): never {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:');
  for (const issue of issues) {
    // eslint-disable-next-line no-console
    console.error(`  ${issue}`);
  }
  process.exit(1);
}

if (!parsed.success) {
  failConfig(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
}

const prod = parsed.data.NODE_ENV === 'production';
const DEV_ACCESS_SECRET = 'dev-access-secret-change-me-please';
const DEV_REFRESH_SECRET = 'dev-refresh-secret-change-me-please';

const accessSecret = (parsed.data.JWT_ACCESS_SECRET ?? '').trim() || (prod ? '' : DEV_ACCESS_SECRET);
const refreshSecret = (parsed.data.JWT_REFRESH_SECRET ?? '').trim() || (prod ? '' : DEV_REFRESH_SECRET);

if (prod) {
  const problems: string[] = [];
  if (accessSecret.length < 32) problems.push('JWT_ACCESS_SECRET: set a random secret of at least 32 characters in production');
  if (refreshSecret.length < 32) problems.push('JWT_REFRESH_SECRET: set a random secret of at least 32 characters in production');
  if (accessSecret === refreshSecret) problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values');
  const knownPublicSecrets = new Set([
    DEV_ACCESS_SECRET,
    DEV_REFRESH_SECRET,
    'dev-access-secret-change-me-please',
    'dev-refresh-secret-change-me-please',
  ]);
  if (knownPublicSecrets.has(accessSecret)) problems.push('JWT_ACCESS_SECRET: publicly known development secrets are forbidden in production');
  if (knownPublicSecrets.has(refreshSecret)) problems.push('JWT_REFRESH_SECRET: publicly known development secrets are forbidden in production');
  if (problems.length) failConfig(problems);
}

/** `true`/`false` or a hop count. Express accepts both. */
function resolveTrustProxy(value: string): boolean | number | string {
  const clean = value.trim().toLowerCase();
  if (clean === 'true') return true;
  if (clean === 'false' || clean === '') return false;
  const hops = Number(clean);
  return Number.isInteger(hops) && hops >= 0 ? hops : value.trim();
}

// The live site always sends a 6-digit code; the flag only relaxes dev/test.
export const env = {
  ...parsed.data,
  JWT_ACCESS_SECRET: accessSecret,
  JWT_REFRESH_SECRET: refreshSecret,
  TRUST_PROXY: resolveTrustProxy(parsed.data.TRUST_PROXY),
  EMAIL_VERIFICATION_REQUIRED: prod ? true : parsed.data.EMAIL_VERIFICATION_REQUIRED,
  MONGO_URI: resolveMongoUri(parsed.data),
};
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export const corsOrigins = [env.CLIENT_URL, 'http://localhost:5173', 'http://127.0.0.1:5173'].filter(
  (v, i, a) => a.indexOf(v) === i,
);

export const mailEnabled = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
export const emailVerificationRequired = env.EMAIL_VERIFICATION_REQUIRED;
export const resendEnabled = Boolean(env.RESEND_API_KEY.trim());
export const khaltiEnabled = Boolean(env.KHALTI_SECRET_KEY);


/**
 * Build the MongoDB connection string without ever printing secrets.
 * Prefer `MONGO_URI`, fall back to `MONGODB_URI`, fill an empty or
 * `<password>` placeholder from `MONGODB_USERNAME` / `MONGODB_PASSWORD`, and
 * default to local dev Mongo.
 */
function resolveMongoUri(data: {
  MONGO_URI?: string;
  MONGODB_URI?: string;
  MONGODB_USERNAME?: string;
  MONGODB_PASSWORD?: string;
}): string {
  const base = (data.MONGO_URI ?? '').trim() || (data.MONGODB_URI ?? '').trim() || 'mongodb://127.0.0.1:27017/kotha';
  const user = (data.MONGODB_USERNAME ?? '').trim();
  const pass = (data.MONGODB_PASSWORD ?? '').trim();

  // Only rewrite when we have a well-formed URL to edit.
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return base;
  }

  // Node's URL setter percent-encodes userinfo; assign raw values once.
  // Separate credentials, when provided, always win over anything in the URI.
  if (user) url.username = user;
  if (pass) url.password = pass;
  // No database name -> Mongo defaults to `test`. Use our `kotha` database.
  if (url.pathname === '' || url.pathname === '/') url.pathname = '/kotha';

  // Re-assemble; strip a trailing '?' when there are no query params.
  let out = url.toString();
  out = out.replace(/\?$/, '');
  return out;
}
