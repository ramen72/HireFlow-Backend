import type { NotificationType, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { logger } from "../../config/logger.js";
import { NotFoundError, UnauthorizedError } from "../../utils/errors.js";
import { notificationProvider } from "../../services/notification/notification.provider.js";

export interface NotifyInput {
  organizationId: string;
  recipientUserId?: string | null;
  recipientEmail: string;
  type: NotificationType;
  subject: string;
  body: string;
  metadata?: Prisma.InputJsonValue;
  url?: string;
}

interface NotificationQuery {
  page: number;
  limit: number;
  unreadOnly?: boolean;
}

function pagination(query: NotificationQuery, total: number) {
  return {
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit)
  };
}

export const notificationService = {
  async notify(input: NotifyInput) {
    const notification = await prisma.notification.create({
      data: {
        organizationId: input.organizationId,
        recipientUserId: input.recipientUserId ?? null,
        recipientEmail: input.recipientEmail,
        type: input.type,
        subject: input.subject,
        body: input.body,
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {})
      }
    });
    try {
      await notificationProvider.send({
        to: input.recipientEmail,
        subject: input.subject,
        body: input.body,
        ...(input.url ? { url: input.url } : {})
      });
    } catch (error) {
      logger.error({ error, notificationId: notification.id, to: input.recipientEmail }, "Failed to dispatch notification");
    }
    return notification;
  },

  async listForUser(userId: string, query: NotificationQuery) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) throw new UnauthorizedError("User not found");
    const email = user.email;
    const where: Prisma.NotificationWhereInput = {
      AND: [
        {
          OR: [
            { recipientUserId: userId },
            { recipientUserId: null, recipientEmail: { equals: email, mode: "insensitive" } }
          ]
        },
        ...(query.unreadOnly ? [{ readAt: null }] : [])
      ]
    };
    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" }
      }),
      prisma.notification.count({ where })
    ]);
    return { items, pagination: pagination(query, total) };
  },

  async listForOrganization(organizationId: string, userId: string, query: NotificationQuery) {
    const where: Prisma.NotificationWhereInput = {
      organizationId,
      recipientUserId: userId,
      ...(query.unreadOnly ? { readAt: null } : {})
    };
    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" }
      }),
      prisma.notification.count({ where })
    ]);
    return { items, pagination: pagination(query, total) };
  },

  async markReadForUser(userId: string, id: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) throw new UnauthorizedError("User not found");
    const email = user.email;
    const existing = await prisma.notification.findFirst({
      where: {
        id,
        OR: [
          { recipientUserId: userId },
          { recipientUserId: null, recipientEmail: { equals: email, mode: "insensitive" } }
        ]
      },
      select: { id: true, readAt: true }
    });
    if (!existing) throw new NotFoundError("Notification not found");
    if (existing.readAt) return prisma.notification.findUniqueOrThrow({ where: { id } });
    return prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  },

  async markReadForOrganization(organizationId: string, userId: string, id: string) {
    const existing = await prisma.notification.findFirst({
      where: { id, organizationId, recipientUserId: userId },
      select: { id: true, readAt: true }
    });
    if (!existing) throw new NotFoundError("Notification not found");
    if (existing.readAt) return prisma.notification.findUniqueOrThrow({ where: { id } });
    return prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  }
};
