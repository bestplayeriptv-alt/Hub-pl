import nodemailer from 'nodemailer';
import type { AppConfig } from '../config/env.ts';

export interface PasswordResetEmailPayload {
  to: string;
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export type PasswordResetMailer = (
  payload: PasswordResetEmailPayload,
  config: AppConfig
) => Promise<void>;

export function isSmtpConfigured(config: AppConfig): boolean {
  return Boolean(config.smtpHost && config.smtpPort > 0 && config.smtpFrom);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendPasswordResetEmail(
  config: AppConfig,
  payload: PasswordResetEmailPayload,
  customMailer?: PasswordResetMailer
): Promise<void> {
  if (customMailer) {
    await customMailer(payload, config);
    return;
  }

  if (!isSmtpConfigured(config)) {
    throw new Error('SMTP não configurado neste servidor.');
  }

  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth:
      config.smtpUser && config.smtpPass
        ? {
            user: config.smtpUser,
            pass: config.smtpPass,
          }
        : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const safeName = escapeHtml(payload.recipientName);
  const safeUrl = escapeHtml(payload.resetUrl);

  await transporter.sendMail({
    from: config.smtpFrom,
    to: payload.to,
    subject: 'Redefinição de senha — HUB DE PLATAFORMAS',
    text: [
      `Olá, ${payload.recipientName}.`,
      '',
      'Recebemos uma solicitação para redefinir sua senha no HUB DE PLATAFORMAS.',
      `Acesse o link abaixo (uso único, válido por ${payload.expiresInMinutes} minutos):`,
      payload.resetUrl,
      '',
      'Se você não solicitou esta alteração, ignore este e-mail.',
    ].join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #18181b; max-width: 560px; margin: 0 auto; padding: 24px;">
        <h2 style="margin: 0 0 12px; font-size: 18px;">HUB DE PLATAFORMAS</h2>
        <p style="margin: 0 0 12px; font-size: 14px;">Olá, ${safeName}.</p>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5;">
          Recebemos uma solicitação para redefinir a senha da sua conta. Este link é de uso único e expira em
          <strong>${payload.expiresInMinutes} minutos</strong>.
        </p>
        <p style="margin: 0 0 20px;">
          <a href="${safeUrl}" style="display: inline-block; background: #09090b; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 600;">
            Redefinir senha
          </a>
        </p>
        <p style="margin: 0; font-size: 12px; color: #71717a;">
          Se você não solicitou esta alteração, nenhuma ação é necessária.
        </p>
      </div>
    `,
  });
}
