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

/** Kept across requests so Gmail sees one connection, not a login per code. */
let smtpTransport: nodemailer.Transporter | null = null;

/** Gmail app passwords are often pasted with spaces; strip them. */
const clean = (value: string) => value.trim().replace(/\s+/g, '');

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

/** Message payload shared by OTP and invitation emails. */
type Rendered = { to: string; subject: string; text: string; html: string };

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
 * Sends the one-time code through SMTP with Nodemailer.
 * Without a configured sender, development logs only that no email was sent.
 */
export async function sendOtpEmail(options: OtpMailOptions): Promise<void> {
  const { subject, line } = copy(options.purpose);
  const { text, html } = body(options, line);
  await deliver({ to: options.to, subject, text, html }, options.purpose ?? 'signin');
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

async function deliver(options: Rendered, purpose: string): Promise<boolean> {
  const { to } = options;
  const smtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

  if (!smtpConfigured) {
    logger.warn({ to, purpose }, 'no mail provider configured; the email was not sent');
    if (isProd) throw new Error('No mail provider is configured (set SMTP_*).');
    return false;
  }

  try {
    await sendViaSmtp(options);
    return true;
  } catch (err) {
    const detail = describeError(err);
    logger.error({ to, purpose, provider: 'smtp', error: detail }, 'could not send verification email');
    // The caller turns this into a 503 with a clear message.
    throw new Error(`smtp: ${detail}`);
  }
}
