import nodemailer, { type Transporter } from 'nodemailer';
import { getSetting } from './db.ts';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT || 587) === 465,
      auth: { user, pass },
    });
  }
  return transporter;
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendPlatformEmail(
  to: string,
  subject: string,
  textBody: string,
  htmlBody?: string
): Promise<{ sent: boolean; reason?: string }> {
  const mailer = getTransporter();
  if (!mailer) {
    return { sent: false, reason: 'SMTP not configured' };
  }

  const supportEmail = getSetting('support_email', '');
  const from = process.env.SMTP_FROM || supportEmail || process.env.SMTP_USER || 'noreply@buildpromptai.app';

  try {
    await mailer.sendMail({
      from: `BuildPromptAI <${from}>`,
      to,
      subject,
      text: textBody,
      html: htmlBody || undefined,
    });
    return { sent: true };
  } catch (err) {
    console.error('Failed to send email:', err);
    return { sent: false, reason: 'SMTP delivery error' };
  }
}
