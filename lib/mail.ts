import "server-only";
import nodemailer from "nodemailer";
import { env } from "@/lib/env";

export function mailConfigured() {
  return Boolean(env.smtp);
}

export type Mail = { to: string[]; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer; contentType: string }[]; /** "<id@host>". The same on every try of the same email. */ messageId?: string; /** The emails this one belongs with, oldest first: mail programs show them as one conversation. */ references?: string[]; replyTo?: string };

/**
 * Sends one email through the TravelXM SMTP account (Zoho in production, Mailpit
 * locally). Every recipient is on the To line of the same message, so it either
 * reaches the mail server for all of them or for none.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const smtp = env.smtp;
  if (!smtp) throw new Error("Email is not set up. Add SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_SENDER_EMAIL.");
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    // 465 speaks TLS from the first byte; 587 and the local catcher upgrade (or not) after connecting.
    secure: smtp.port === 465,
    auth: smtp.user && smtp.pass ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({
      from: { name: smtp.senderName, address: smtp.sender },
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
      ...(mail.messageId ? { messageId: mail.messageId } : {}),
      ...(mail.references?.length ? { references: mail.references, inReplyTo: mail.references[0] } : {}),
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    });
  } finally {
    transport.close();
  }
}
