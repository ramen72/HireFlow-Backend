import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { notificationService } from "../notification/notification.service.js";
import { offerService } from "../offer/offer.service.js";
import type { dispatchRemindersSchema } from "./reminder.validation.js";

type DispatchRemindersInput = z.infer<typeof dispatchRemindersSchema>;

const DEFAULT_INTERVIEW_WINDOW_HOURS = 24;
const DEFAULT_OFFER_WINDOW_HOURS = 48;

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

export interface ReminderDispatchResult {
  organizationId: string | null;
  interviewReminders: number;
  offerReminders: number;
  total: number;
  checkedAt: string;
}

export const reminderService = {
  async dispatchDueReminders(input: DispatchRemindersInput = {}): Promise<ReminderDispatchResult> {
    const now = new Date();
    const interviewWindowEnd = addHours(now, input.interviewWindowHours ?? DEFAULT_INTERVIEW_WINDOW_HOURS);
    const offerWindowEnd = addHours(now, input.offerWindowHours ?? DEFAULT_OFFER_WINDOW_HOURS);
    const organizationFilter = input.organizationId ? { organizationId: input.organizationId } : {};

    // Ensure expired offers are transitioned before selecting pending offers to remind.
    await offerService.expireOffers(input.organizationId);

    const interviews = await prisma.interview.findMany({
      where: {
        ...organizationFilter,
        status: "SCHEDULED",
        reminderSentAt: null,
        candidateResponse: { not: "DECLINED" },
        scheduledAt: { gt: now, lte: interviewWindowEnd },
        application: { deletedAt: null, status: { not: "DELETED" } }
      },
      select: {
        id: true,
        organizationId: true,
        applicationId: true,
        title: true,
        mode: true,
        scheduledAt: true,
        durationMinutes: true,
        timezone: true,
        location: true,
        application: {
          select: {
            job: { select: { title: true } },
            candidate: { select: { email: true, userId: true } }
          }
        }
      },
      orderBy: { scheduledAt: "asc" }
    });

    let interviewReminders = 0;
    for (const interview of interviews) {
      const claimed = await prisma.interview.updateMany({
        where: {
          id: interview.id,
          status: "SCHEDULED",
          reminderSentAt: null,
          scheduledAt: { gt: now }
        },
        data: { reminderSentAt: now }
      });
      if (claimed.count === 0) continue;
      interviewReminders += 1;
      const jobTitle = interview.application.job.title;
      await notificationService.notify({
        organizationId: interview.organizationId,
        recipientUserId: interview.application.candidate.userId,
        recipientEmail: interview.application.candidate.email,
        type: "INTERVIEW_REMINDER",
        subject: `Interview reminder: ${interview.title}`,
        body: `Reminder: your interview for ${jobTitle} is scheduled for ${interview.scheduledAt.toISOString()} (${interview.durationMinutes} minutes, ${interview.mode}).`,
        metadata: {
          interviewId: interview.id,
          applicationId: interview.applicationId,
          scheduledAt: interview.scheduledAt.toISOString(),
          jobTitle
        }
      });
    }

    const offers = await prisma.offer.findMany({
      where: {
        ...organizationFilter,
        status: "SENT",
        reminderSentAt: null,
        expiresAt: { gt: now, lte: offerWindowEnd },
        application: { deletedAt: null, status: "OFFER" }
      },
      select: {
        id: true,
        organizationId: true,
        applicationId: true,
        title: true,
        expiresAt: true,
        candidate: { select: { email: true, userId: true } },
        job: { select: { title: true } }
      },
      orderBy: { expiresAt: "asc" }
    });

    let offerReminders = 0;
    for (const offer of offers) {
      const claimed = await prisma.offer.updateMany({
        where: {
          id: offer.id,
          status: "SENT",
          reminderSentAt: null,
          expiresAt: { gt: now }
        },
        data: { reminderSentAt: now }
      });
      if (claimed.count === 0) continue;
      offerReminders += 1;
      await notificationService.notify({
        organizationId: offer.organizationId,
        recipientUserId: offer.candidate.userId,
        recipientEmail: offer.candidate.email,
        type: "OFFER_REMINDER",
        subject: `Offer reminder: ${offer.title}`,
        body: `Reminder: your offer for ${offer.job.title} expires at ${offer.expiresAt.toISOString()}. Please review and respond before it expires.`,
        metadata: {
          offerId: offer.id,
          applicationId: offer.applicationId,
          expiresAt: offer.expiresAt.toISOString(),
          jobTitle: offer.job.title
        }
      });
    }

    return {
      organizationId: input.organizationId ?? null,
      interviewReminders,
      offerReminders,
      total: interviewReminders + offerReminders,
      checkedAt: now.toISOString()
    };
  }
};
