import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

export interface OtpMailOptions {
  to: string;
  code: string;
  expiresInMinutes: number;
  /** Changes only the wording; every message carries the same 4-digit code. */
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

/** Sends the one-time code. Without SMTP configured the code is only logged so the flow can be exercised. */
export async function sendOtpEmail({ to, code, expiresInMinutes, purpose = 'signin' }: OtpMailOptions): Promise<void> {
  const configured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  if (!configured) {
    logger.warn({ to, code, purpose }, 'SMTP is not configured; the OTP code was not sent by email');
    return;
  }

  const { subject, line } = copy(purpose);
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
  await transporter.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    text: `${line}: ${code}. It expires in ${expiresInMinutes} minutes. If you did not ask for this, you can ignore this email.`,
    html: `<p>${line}:</p><p style="font-size:28px;letter-spacing:8px;font-family:monospace"><strong>${code}</strong></p><p>It expires in ${expiresInMinutes} minutes. If you did not ask for this, you can ignore this email.</p>`,
  });
}
