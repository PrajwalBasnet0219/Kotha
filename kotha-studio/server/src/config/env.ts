import { z } from 'zod';
import dotenv from 'dotenv';

// Read server/.env then repo/.env; secrets stay out of git.
dotenv.config({ path: ['.env', '../.env'] });

/** Fail fast: the API refuses to boot with a missing or malformed environment. */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),

  // MONGO_URI preferred; MONGODB_URI (e.g. from Atlas) is an alias.
  MONGO_URI: z.string().min(1).optional(),
  MONGODB_URI: z.string().optional().default(''),
  // Atlas credentials fill an empty/<password> placeholder inside the URI.
  // Never logged; secrets stay in `.env` or the host env.
  MONGODB_USERNAME: z.string().optional().default(''),
  MONGODB_PASSWORD: z.string().optional().default(''),

  // Production must supply its own long secrets; a public default is forgeable.
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),

  // Proxy hops vary (Cloudflare/Vercel); a hardcoded `1` is wrong.
  TRUST_PROXY: z.string().default('1'),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Kotha Studio <no-reply@kotha.studio>'),

  // Dev/test escape hatch; production always requires verification. Not a secret.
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

/** `true`/`false` or a hop count; Express accepts both. */
function resolveTrustProxy(value: string): boolean | number | string {
  const clean = value.trim().toLowerCase();
  if (clean === 'true') return true;
  if (clean === 'false' || clean === '') return false;
  const hops = Number(clean);
  return Number.isInteger(hops) && hops >= 0 ? hops : value.trim();
}

// Production always verifies.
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
export const khaltiEnabled = Boolean(env.KHALTI_SECRET_KEY);


/** Build the Mongo URI without printing secrets; fill placeholder credentials and default to dev. */
function resolveMongoUri(data: {
  MONGO_URI?: string;
  MONGODB_URI?: string;
  MONGODB_USERNAME?: string;
  MONGODB_PASSWORD?: string;
}): string {
  const base = (data.MONGO_URI ?? '').trim() || (data.MONGODB_URI ?? '').trim() || 'mongodb://127.0.0.1:27017/kotha';
  const user = (data.MONGODB_USERNAME ?? '').trim();
  const pass = (data.MONGODB_PASSWORD ?? '').trim();

  // Only rewrite a well-formed URL.
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return base;
  }

  // Node percent-encodes userinfo; explicit credentials win over the URI.
  if (user) url.username = user;
  if (pass) url.password = pass;
  // Mongo defaults to `test` when no database is named.
  if (url.pathname === '' || url.pathname === '/') url.pathname = '/kotha';

  // Re-assemble; strip a trailing '?' when there are no query params.
  let out = url.toString();
  out = out.replace(/\?$/, '');
  return out;
}
