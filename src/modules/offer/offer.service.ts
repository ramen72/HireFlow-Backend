import type { Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { claimCandidateProfiles } from "../../services/candidate-identity.service.js";
import { notificationService } from "../notification/notification.service.js";
import type { NotificationType } from "../../generated/prisma/client.js";
import type {
  candidateOfferQuerySchema,
  createOfferSchema,
  declineOfferSchema,
  offerQuerySchema,
  updateOfferSchema
} from "./offer.validation.js";

type CreateOfferInput = z.infer<typeof createOfferSchema>;
type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
type OfferQuery = z.infer<typeof offerQuerySchema>;
type CandidateOfferQuery = z.infer<typeof candidateOfferQuerySchema>;
type DeclineOfferInput = z.infer<typeof declineOfferSchema>;

const OFFER_CREATE_APPLICATION_STATUSES = ["SHORTLISTED", "INTERVIEW", "OFFER"] as const;
const TERMINAL_APPLICATION_STATUSES = ["HIRED", "REJECTED", "WITHDRAWN", "DELETED"] as const;
const DEFAULT_OFFER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const offerListInclude = {
  candidate: { select: { id: true, fullName: true, email: true, phone: true } },
  job: { select: { id: true, title: true, slug: true, jobCode: true } },
  application: { select: { id: true, status: true, candidateId: true, jobId: true } }
} satisfies Prisma.OfferInclude;

const offerDetailInclude = {
  ...offerListInclude,
  createdBy: { select: { id: true, name: true, email: true } },
  events: {
    orderBy: { createdAt: "asc" },
    include: { actor: { select: { id: true, name: true, email: true } } }
  }
} satisfies Prisma.OfferInclude;

const candidateOfferInclude = {
  job: {
    select: {
      id: true,
      title: true,
      slug: true,
      jobCode: true,
      employmentType: true,
      workplaceType: true,
      experienceLevel: true,
      city: true,
      country: true,
      organization: { select: { id: true, name: true, slug: true, logo: true } }
    }
  },
  events: {
    select: { fromStatus: true, toStatus: true, note: true, createdAt: true },
    orderBy: { createdAt: "asc" as const }
  }
} satisfies Prisma.OfferInclude;

async function notifyCandidateForOffer(
  organizationId: string,
  candidateId: string,
  type: NotificationType,
  subject: string,
  body: string,
  metadata?: Prisma.InputJsonValue
) {
  const candidate = await prisma.candidateProfile.findUnique({
    where: { id: candidateId },
    select: { email: true, userId: true }
  });
  if (!candidate) return;
  await notificationService.notify({
    organizationId,
    recipientUserId: candidate.userId,
    recipientEmail: candidate.email,
    type,
    subject,
    body,
    ...(metadata !== undefined ? { metadata } : {})
  });
}

async function notifyUser(
  organizationId: string,
  userId: string,
  type: NotificationType,
  subject: string,
  body: string,
  metadata?: Prisma.InputJsonValue
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true }
  });
  if (!user) return;
  await notificationService.notify({
    organizationId,
    recipientUserId: user.id,
    recipientEmail: user.email,
    type,
    subject,
    body,
    ...(metadata !== undefined ? { metadata } : {})
  });
}

async function expireOffers(organizationId?: string) {
  const now = new Date();
  const expired = await prisma.offer.findMany({
    where: {
      status: "SENT",
      expiresAt: { lte: now },
      ...(organizationId ? { organizationId } : {})
    },
    select: { id: true, organizationId: true, candidateId: true, title: true }
  });
  for (const offer of expired) {
    let transitioned = false;
    await prisma.$transaction(async (tx) => {
      const result = await tx.offer.updateMany({
        where: { id: offer.id, status: "SENT" },
        data: { status: "EXPIRED", expiredAt: now }
      });
      if (result.count === 0) return;
      transitioned = true;
      await tx.offerEvent.create({
        data: {
          organizationId: offer.organizationId,
          offerId: offer.id,
          fromStatus: "SENT",
          toStatus: "EXPIRED",
          actorId: null,
          note: "Offer expired automatically"
        }
      });
    });
    if (transitioned) {
      await notifyCandidateForOffer(
        offer.organizationId,
        offer.candidateId,
        "OFFER_WITHDRAWN",
        `Offer expired: ${offer.title}`,
        `Your offer for ${offer.title} has expired.`,
        { offerId: offer.id, status: "EXPIRED" }
      );
    }
  }
  return expired.length;
}

async function findOffer(organizationId: string, id: string) {
  const offer = await prisma.offer.findFirst({
    where: { id, organizationId },
    include: offerDetailInclude
  });
  if (!offer) throw new NotFoundError("Offer not found");
  return offer;
}

async function getOfferWithDetail(organizationId: string, id: string) {
  const offer = await prisma.offer.findFirst({
    where: { id, organizationId },
    include: offerDetailInclude
  });
  if (!offer) throw new NotFoundError("Offer not found");
  return offer;
}

async function getApplicationForOffer(organizationId: string, applicationId: string) {
  const application = await prisma.application.findFirst({
    where: { id: applicationId, organizationId, deletedAt: null, status: { not: "DELETED" } },
    include: { job: true }
  });
  if (!application) {
    throw new ConflictError("Application must belong to this organization and not be deleted");
  }
  return application;
}

async function settleActiveOffersForApplication(
  tx: Prisma.TransactionClient,
  organizationId: string,
  applicationId: string,
  actorId: string,
  reason: string
) {
  const activeOffers = await tx.offer.findMany({
    where: { organizationId, applicationId, status: { in: ["DRAFT", "SENT"] } },
    select: { id: true, status: true }
  });
  const now = new Date();
  for (const offer of activeOffers) {
    const result = await tx.offer.updateMany({
      where: { id: offer.id, status: offer.status },
      data: { status: "WITHDRAWN", withdrawnAt: now }
    });
    if (result.count === 0) continue;
    await tx.offerEvent.create({
      data: {
        organizationId,
        offerId: offer.id,
        fromStatus: offer.status,
        toStatus: "WITHDRAWN",
        actorId,
        note: reason
      }
    });
  }
}

function candidateOfferView<T extends { candidate?: unknown; createdById?: string; events?: unknown }>(offer: T) {
  const { candidate: _candidate, createdById: _createdById, ...view } = offer;
  return view;
}

export const offerService = {
  async expireOffers(organizationId?: string) {
    return expireOffers(organizationId);
  },

  async create(organizationId: string, userId: string, input: CreateOfferInput) {
    const application = await getApplicationForOffer(organizationId, input.applicationId);
    if (application.status === "OFFER") {
      // Allowed only when no active offer exists.
    } else if (
      !(OFFER_CREATE_APPLICATION_STATUSES as readonly string[]).includes(application.status)
    ) {
      throw new ConflictError(
        `Offers can only be prepared for shortlisted, interview or offer-stage applications (current: ${application.status})`
      );
    }
    if ((TERMINAL_APPLICATION_STATUSES as readonly string[]).includes(application.status)) {
      throw new ConflictError(`Cannot create an offer for an application in ${application.status} status`);
    }

    const existing = await prisma.offer.findFirst({
      where: {
        organizationId,
        applicationId: application.id,
        status: { in: ["DRAFT", "SENT"] }
      },
      select: { id: true }
    });
    if (existing) throw new ConflictError("An active offer already exists for this application");

    const expiresAt = input.expiresAt ?? new Date(Date.now() + DEFAULT_OFFER_TTL_MS);
    return prisma.$transaction(async (tx) => {
      const offer = await tx.offer.create({
        data: {
          organizationId,
          applicationId: application.id,
          candidateId: application.candidateId,
          jobId: application.jobId,
          createdById: userId,
          title: input.title ?? `${application.job.title} Offer`,
          employmentType: application.job.employmentType,
          salary: input.salary,
          currency: input.currency ?? application.job.salaryCurrency,
          salaryPeriod: input.salaryPeriod ?? application.job.salaryPeriod,
          startDate: input.startDate,
          expiresAt,
          ...(input.benefits !== undefined ? { benefits: input.benefits } : {}),
          ...(input.terms !== undefined ? { terms: input.terms } : {})
        }
      });
      await tx.offerEvent.create({
        data: {
          organizationId,
          offerId: offer.id,
          fromStatus: null,
          toStatus: "DRAFT",
          actorId: userId,
          note: null
        }
      });
      return tx.offer.findUniqueOrThrow({ where: { id: offer.id }, include: offerDetailInclude });
    });
  },

  async list(organizationId: string, query: OfferQuery) {
    await expireOffers(organizationId);
    const where: Prisma.OfferWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.applicationId ? { applicationId: query.applicationId } : {}),
      ...(query.jobId ? { jobId: query.jobId } : {}),
      ...(query.candidateId ? { candidateId: query.candidateId } : {})
    };
    const [items, total] = await Promise.all([
      prisma.offer.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: offerListInclude
      }),
      prisma.offer.count({ where })
    ]);
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async get(organizationId: string, id: string) {
    await expireOffers(organizationId);
    return getOfferWithDetail(organizationId, id);
  },

  async update(organizationId: string, id: string, input: UpdateOfferInput) {
    await expireOffers(organizationId);
    const offer = await findOffer(organizationId, id);
    if (offer.status !== "DRAFT") {
      throw new ConflictError("Only draft offers can be updated");
    }
    const data: Prisma.OfferUncheckedUpdateInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.salary !== undefined) data.salary = input.salary;
    if (input.currency !== undefined) data.currency = input.currency;
    if (input.salaryPeriod !== undefined) data.salaryPeriod = input.salaryPeriod;
    if (input.startDate !== undefined) data.startDate = input.startDate;
    if (input.expiresAt !== undefined) data.expiresAt = input.expiresAt;
    if (input.benefits !== undefined) data.benefits = input.benefits;
    if (input.terms !== undefined) data.terms = input.terms;
    const updated = await prisma.offer.update({ where: { id }, data });
    return getOfferWithDetail(organizationId, updated.id);
  },

  async send(organizationId: string, userId: string, id: string) {
    await expireOffers(organizationId);
    const offer = await findOffer(organizationId, id);
    if (offer.status !== "DRAFT") throw new ConflictError("Only draft offers can be sent");
    if (offer.expiresAt <= new Date()) throw new ConflictError("Offer expiry must be in the future");
    const application = await getApplicationForOffer(organizationId, offer.applicationId);
    if ((TERMINAL_APPLICATION_STATUSES as readonly string[]).includes(application.status)) {
      throw new ConflictError(`Cannot send an offer for an application in ${application.status} status`);
    }
    if (!["SHORTLISTED", "INTERVIEW", "OFFER"].includes(application.status)) {
      throw new ConflictError(
        `Offers can only be sent for shortlisted, interview or offer-stage applications (current: ${application.status})`
      );
    }

    const now = new Date();
    const sent = await prisma.$transaction(async (tx) => {
      const updated = await tx.offer.updateMany({
        where: { id, organizationId, status: "DRAFT" },
        data: { status: "SENT", sentAt: now }
      });
      if (updated.count === 0) throw new ConflictError("Offer changed concurrently");
      await tx.offerEvent.create({
        data: {
          organizationId,
          offerId: id,
          fromStatus: "DRAFT",
          toStatus: "SENT",
          actorId: userId,
          note: null
        }
      });
      if (application.status !== "OFFER") {
        const moved = await tx.application.updateMany({
          where: {
            id: application.id,
            organizationId,
            status: application.status,
            deletedAt: null
          },
          data: { status: "OFFER" }
        });
        if (moved.count === 0) throw new ConflictError("Application stage changed concurrently");
        await tx.applicationStatusHistory.create({
          data: {
            organizationId,
            applicationId: application.id,
            fromStatus: application.status,
            toStatus: "OFFER",
            changedById: userId,
            note: `Offer sent: ${offer.title}`
          }
        });
      }
      return tx.offer.findUniqueOrThrow({ where: { id }, include: offerDetailInclude });
    });
    await notifyCandidateForOffer(
      organizationId,
      sent.candidateId,
      "OFFER_SENT",
      `Offer sent: ${sent.title}`,
      `You have received an offer for ${sent.title}. Please review and respond before ${sent.expiresAt.toISOString()}.`,
      { offerId: sent.id, applicationId: sent.applicationId }
    );
    return sent;
  },

  async withdraw(organizationId: string, userId: string, id: string) {
    await expireOffers(organizationId);
    const offer = await findOffer(organizationId, id);
    if (!["DRAFT", "SENT"].includes(offer.status)) {
      throw new ConflictError(`Cannot withdraw a ${offer.status.toLowerCase()} offer`);
    }
    const previousStatus = offer.status;
    const now = new Date();
    const withdrawn = await prisma.$transaction(async (tx) => {
      const updated = await tx.offer.updateMany({
        where: { id, organizationId, status: previousStatus },
        data: { status: "WITHDRAWN", withdrawnAt: now }
      });
      if (updated.count === 0) throw new ConflictError("Offer changed concurrently");
      await tx.offerEvent.create({
        data: {
          organizationId,
          offerId: id,
          fromStatus: previousStatus,
          toStatus: "WITHDRAWN",
          actorId: userId,
          note: null
        }
      });
      return tx.offer.findUniqueOrThrow({ where: { id }, include: offerDetailInclude });
    });
    if (previousStatus === "SENT") {
      await notifyCandidateForOffer(
        organizationId,
        withdrawn.candidateId,
        "OFFER_WITHDRAWN",
        `Offer withdrawn: ${withdrawn.title}`,
        `The offer for ${withdrawn.title} has been withdrawn.`,
        { offerId: withdrawn.id, applicationId: withdrawn.applicationId }
      );
    }
    return withdrawn;
  },

  async candidateList(userId: string, query: CandidateOfferQuery) {
    await claimCandidateProfiles(userId);
    await expireOffers();
    const where: Prisma.OfferWhereInput = {
      candidate: { userId },
      status: query.status ? query.status : { not: "DRAFT" }
    };
    const [items, total] = await Promise.all([
      prisma.offer.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: candidateOfferInclude
      }),
      prisma.offer.count({ where })
    ]);
    return {
      items: items.map((offer) => candidateOfferView(offer)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async candidateGet(userId: string, id: string) {
    await claimCandidateProfiles(userId);
    await expireOffers();
    const offer = await prisma.offer.findFirst({
      where: { id, candidate: { userId }, status: { not: "DRAFT" } },
      include: candidateOfferInclude
    });
    if (!offer) throw new NotFoundError("Offer not found");
    return candidateOfferView(offer);
  },

  async candidateAccept(userId: string, id: string) {
    await claimCandidateProfiles(userId);
    await expireOffers();
    const offer = await prisma.offer.findFirst({
      where: { id, candidate: { userId }, status: { not: "DRAFT" } },
      include: { application: { select: { id: true, status: true, deletedAt: true } } }
    });
    if (!offer) throw new NotFoundError("Offer not found");
    if (offer.status === "EXPIRED") throw new ConflictError("Offer has expired");
    if (offer.status !== "SENT") throw new ConflictError("Offer is no longer pending");
    if (offer.expiresAt <= new Date()) throw new ConflictError("Offer has expired");
    if (offer.application.deletedAt || offer.application.status !== "OFFER") {
      throw new ConflictError("Application is no longer awaiting offer acceptance");
    }

    const now = new Date();
    const accepted = await prisma.$transaction(async (tx) => {
      const updated = await tx.offer.updateMany({
        where: { id, status: "SENT", expiresAt: { gt: now } },
        data: { status: "ACCEPTED", acceptedAt: now, respondedAt: now }
      });
      if (updated.count === 0) throw new ConflictError("Offer changed concurrently or expired");
      await tx.offerEvent.create({
        data: {
          organizationId: offer.organizationId,
          offerId: id,
          fromStatus: "SENT",
          toStatus: "ACCEPTED",
          actorId: userId,
          note: null
        }
      });
      const moved = await tx.application.updateMany({
        where: { id: offer.applicationId, organizationId: offer.organizationId, status: "OFFER", deletedAt: null },
        data: { status: "HIRED", hiredAt: now }
      });
      if (moved.count === 0) throw new ConflictError("Application stage changed concurrently");
      await tx.applicationStatusHistory.create({
        data: {
          organizationId: offer.organizationId,
          applicationId: offer.applicationId,
          fromStatus: "OFFER",
          toStatus: "HIRED",
          changedById: userId,
          note: "Offer accepted"
        }
      });
      return tx.offer.findUniqueOrThrow({ where: { id }, include: offerDetailInclude });
    });
    await notifyUser(
      offer.organizationId,
      offer.createdById,
      "OFFER_ACCEPTED",
      `Offer accepted: ${accepted.title}`,
      `The candidate accepted the offer for ${accepted.title}. The application has been moved to HIRED.`,
      { offerId: accepted.id, applicationId: accepted.applicationId }
    );
    return accepted;
  },

  async candidateDecline(userId: string, id: string, input: DeclineOfferInput) {
    await claimCandidateProfiles(userId);
    await expireOffers();
    const offer = await prisma.offer.findFirst({
      where: { id, candidate: { userId }, status: { not: "DRAFT" } },
      include: { application: { select: { id: true, status: true, deletedAt: true } } }
    });
    if (!offer) throw new NotFoundError("Offer not found");
    if (offer.status === "EXPIRED") throw new ConflictError("Offer has expired");
    if (offer.status !== "SENT") throw new ConflictError("Offer is no longer pending");
    if (offer.expiresAt <= new Date()) throw new ConflictError("Offer has expired");
    if (offer.application.deletedAt || offer.application.status !== "OFFER") {
      throw new ConflictError("Application is no longer awaiting offer acceptance");
    }

    const now = new Date();
    const reason = input.reason ?? null;
    const declined = await prisma.$transaction(async (tx) => {
      const updated = await tx.offer.updateMany({
        where: { id, status: "SENT", expiresAt: { gt: now } },
        data: {
          status: "DECLINED",
          declinedAt: now,
          respondedAt: now,
          declineReason: reason
        }
      });
      if (updated.count === 0) throw new ConflictError("Offer changed concurrently or expired");
      await tx.offerEvent.create({
        data: {
          organizationId: offer.organizationId,
          offerId: id,
          fromStatus: "SENT",
          toStatus: "DECLINED",
          actorId: userId,
          note: reason
        }
      });
      const moved = await tx.application.updateMany({
        where: { id: offer.applicationId, organizationId: offer.organizationId, status: "OFFER", deletedAt: null },
        data: { status: "REJECTED", rejectedAt: now }
      });
      if (moved.count === 0) throw new ConflictError("Application stage changed concurrently");
      await tx.applicationStatusHistory.create({
        data: {
          organizationId: offer.organizationId,
          applicationId: offer.applicationId,
          fromStatus: "OFFER",
          toStatus: "REJECTED",
          changedById: userId,
          note: reason ? `Offer declined: ${reason}` : "Offer declined"
        }
      });
      return tx.offer.findUniqueOrThrow({ where: { id }, include: offerDetailInclude });
    });
    await notifyUser(
      offer.organizationId,
      offer.createdById,
      "OFFER_DECLINED",
      `Offer declined: ${declined.title}`,
      `The candidate declined the offer for ${declined.title}.${reason ? ` Reason: ${reason}` : ""}`,
      { offerId: declined.id, applicationId: declined.applicationId, reason }
    );
    return declined;
  },

  settleActiveOffersForApplication
};
