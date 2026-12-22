import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
});

export async function sendEmail(to: string, subject: string, url: string, action: string): Promise<void> {
  try {
    await transporter.sendMail({
      from: env.EMAIL_FROM,
      to,
      subject,
      text: `${action}: ${url}`,
      html: `<p>${action}</p><p><a href="${url}">${url}</a></p>`
    });
  } catch (error) {
    logger.error({ error, to }, "Failed to send email");
  }
}
