import nodemailer from 'nodemailer';
import { env, isProd } from '../config/env';
import { logger } from '../config/logger';

export interface OtpMailOptions {
  to: string;
  code: string;
  expiresInMinutes: number;
  /** Changes only the wording; every message carries the same 6-digit code. */
  purpose?: 'signup' | 'reset' | 'admin' | 'signin';
}

const copy = (purpose: OtpMailOptions['purpose']): { subject: string; line: string } => {
  switch (purpose) {
    case 'signup':
      return {
        subject: 'Your Kotha Studio sign-up code',
        line: 'Use this code to finish creating your Kotha Studio account',
      };
    case 'reset':
      return {
        subject: 'Reset your Kotha Studio password',
        line: 'Use this code to choose a new Kotha Studio password',
      };
    case 'admin':
      return {
        subject: 'Kotha Studio password change',
        line: 'The studio is changing your password. Use this code to confirm it',
      };
    default:
      return {
        subject: 'Kotha Studio verification code',
        line: 'Your Kotha Studio verification code is',
      };
  }
};

/** Keep a blocked SMTP port from hanging the request forever. */
const SMTP_TIMEOUT_MS = 9_000;
const HTTP_TIMEOUT_MS = 10_000;

/** Kept across requests so Gmail sees one connection, not a login per code. */
let smtpTransport: nodemailer.Transporter | null = null;

/** Gmail app passwords are often pasted with spaces; strip them. */
const clean = (value: string) => value.trim().replace(/\s+/g, '');

type From = { name: string; email: string };

/** Accept `Name <mail@x>`, a bare address, or `Name mail@x`. */
function parseFrom(raw: string): From {
  const value = raw.trim();
  const bracketed = value.match(/^(.*)<([^<>]+)>\s*$/);
  if (bracketed) {
    const name = bracketed[1].trim().replace(/^"|"$/g, '').trim();
    return { name: name || 'Kotha Studio', email: bracketed[2].trim() };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { name: 'Kotha Studio', email: value };
  }
  const parts = value.split(/\s+/);
  const email = parts.pop() ?? '';
  return { name: parts.join(' ').trim() || 'Kotha Studio', email };
}

/** Never log a password or a full app-password-shaped string. */
function describeError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err).slice(0, 300);
  const e = err as { code?: string; command?: string; response?: string; message?: string };
  return [e.code, e.command, e.response, e.message].filter(Boolean).join(' | ').slice(0, 400);
}

function body(options: OtpMailOptions, line: string) {
  const text = `${line}: ${options.code}. It expires in ${options.expiresInMinutes} minutes. If you did not ask for this, you can ignore this email.`;
  const html = `<p>${line}:</p><p style="font-size:28px;letter-spacing:8px;font-family:monospace"><strong>${options.code}</strong></p><p>It expires in ${options.expiresInMinutes} minutes. If you did not ask for this, you can ignore this email.</p>`;
  return { text, html };
}

/** HTTPS sender for hosts that block outbound SMTP (Vercel). */
type Rendered = { to: string; subject: string; text: string; html: string };

async function sendViaResend(options: Rendered): Promise<void> {
  const from = parseFrom(env.MAIL_FROM);
  const { subject, text, html } = options;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: from.name ? `${from.name} <${from.email}>` : from.email,
      to: [options.to],
      subject,
      text,
      html,
    }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend ${response.status}: ${detail.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
}

async function sendViaSmtp(options: Rendered): Promise<void> {
  const { subject, text, html } = options;

  // Reuse one pooled connection: repeated Gmail logins are slower and more
  // likely to be throttled than a kept-alive socket.
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: env.SMTP_HOST.trim(),
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER.trim(), pass: clean(env.SMTP_PASS) },
      pool: true,
      maxConnections: 2,
      maxMessages: 20,
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
      tls: { minVersion: 'TLSv1.2' },
    });
  }

  await smtpTransport.sendMail({
    from: env.MAIL_FROM,
    to: options.to,
    subject,
    text,
    html,
  });
}

/**
 * Sends the one-time code.
 *
 * A HTTPS sender is tried first when `RESEND_API_KEY` is set — it works on
 * hosts that block SMTP ports. Order: Resend, then SMTP. `MAIL_PROVIDER` can
 * force `resend` (disable SMTP) or `smtp` (disable Resend); default `auto`.
 * SMTP is the local/default sender and the fallback. Without any configured
 * the code is only logged so the flow can still be exercised in development.
 */
export async function sendOtpEmail(options: OtpMailOptions): Promise<void> {
  const { subject, line } = copy(options.purpose);
  const { text, html } = body(options, line);
  await deliver({ to: options.to, subject, text, html }, options.purpose ?? 'signin', options.code);
}

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Tells an existing account that a plan owner opened a plan's blueprint editor to them. */
export async function sendPlanInviteEmail(options: {
  to: string;
  inviterName: string;
  planName: string;
  link: string;
  expiresAt: string;
}): Promise<boolean> {
  const subject = `${options.inviterName} invited you to edit ${options.planName}`;
  const expiresOn = new Date(options.expiresAt).toISOString().slice(0, 10);
  const expiryNote = `This invitation expires on ${expiresOn}; after that, you must be invited again.`;
  const text = `${options.inviterName} invited you to work on "${options.planName}" in the Kotha Studio blueprint editor.\n\nOpen it (sign in with this email address): ${options.link}\n\n${expiryNote}\n\nIf you were not expecting this, you can ignore this email.`;
  const html = `<p>${esc(options.inviterName)} invited you to work on <strong>${esc(options.planName)}</strong> in the Kotha Studio blueprint editor.</p><p><a href="${esc(options.link)}">Open the blueprint editor</a></p><p>Sign in with this email address to get in. If you were not expecting this, you can ignore this email.</p><p>${esc(expiryNote)}</p>`;
  return deliver({ to: options.to, subject, text, html }, 'invite');
}

async function deliver(options: Rendered, purpose: string, code?: string): Promise<boolean> {
  const { to } = options;
  const smtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  const resendConfigured = Boolean(env.RESEND_API_KEY.trim());
  const provider = env.MAIL_PROVIDER;
  const resendAllowed = provider === 'auto' || provider === 'resend';
  const smtpAllowed = provider === 'auto' || provider === 'smtp';

  const useResend = resendConfigured && resendAllowed;
  const useSmtp = smtpConfigured && smtpAllowed;

  if (!useResend && !useSmtp) {
    logger.warn({ to, code, purpose }, 'no mail provider configured; the email was not sent');
    if (isProd) {
      throw new Error('No mail provider is configured (set RESEND_API_KEY or SMTP_*).');
    }
    return false;
  }

  const attempts: Array<{ provider: 'resend' | 'smtp'; run: () => Promise<void> }> = [];
  if (useResend) attempts.push({ provider: 'resend', run: () => sendViaResend(options) });
  if (useSmtp) attempts.push({ provider: 'smtp', run: () => sendViaSmtp(options) });

  const failures: string[] = [];
  for (const attempt of attempts) {
    try {
      await attempt.run();
      if (failures.length) {
        logger.warn({ to, purpose, failures }, `verification code sent via ${attempt.provider} after a fallback`);
      }
      return true;
    } catch (err) {
      const detail = describeError(err);
      failures.push(`${attempt.provider}: ${detail}`);
      logger.error({ to, purpose, provider: attempt.provider, error: detail }, 'could not send verification email');
    }
  }

  // Every provider failed. The caller turns this into a 503 with a clear message.
  throw new Error(failures.join(' || '));
}
