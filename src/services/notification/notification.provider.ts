import { env } from "../../config/env.js";
import { sendEmail } from "../email.service.js";

export interface NotificationMessage {
  to: string;
  subject: string;
  body: string;
  url?: string;
}

export interface NotificationProvider {
  send(message: NotificationMessage): Promise<void>;
}

/**
 * Default provider adapter. It delegates delivery to the existing SMTP email
 * helper so notification call sites never talk to an email SDK directly.
 */
export class EmailNotificationProvider implements NotificationProvider {
  async send(message: NotificationMessage): Promise<void> {
    await sendEmail(message.to, message.subject, message.url ?? env.FRONTEND_URL, message.body);
  }
}

export const notificationProvider: NotificationProvider = new EmailNotificationProvider();
