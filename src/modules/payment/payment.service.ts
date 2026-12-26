import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";

import type {
  CreateCheckoutInput,
  CreatePortalInput
} from "./payment.validation.js";
import { PaymentProvider } from "./payment.provider.js";
import { StripePaymentProvider } from "./stripe.provider.js";

function getPaymentProvider(): PaymentProvider {
  if (env.PAYMENT_PROVIDER === "stripe") {
    if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
      throw new AppError(
        500,
        "Stripe credentials are not configured in environment variables"
      );
    }
    return new StripePaymentProvider(
      env.STRIPE_SECRET_KEY,
      env.STRIPE_WEBHOOK_SECRET
    );
  }

  throw new AppError(500, `Unsupported payment provider: ${env.PAYMENT_PROVIDER}`);
}

export async function listPlans() {
  return prisma.plan.findMany({
    where: { isActive: true },
    orderBy: { price: "asc" }
  });
}

export async function getSubscription(organizationId: string) {
  return prisma.subscription.findUnique({
    where: { organizationId },
    include: {
      plan: true,
      invoices: {
        orderBy: { createdAt: "desc" },
        take: 10
      }
    }
  });
}

export async function createCheckoutSession(
  organizationId: string,
  userEmail: string,
  input: CreateCheckoutInput
) {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true, email: true }
  });

  if (!organization) {
    throw new AppError(404, "Organization not found");
  }

  const plan = await prisma.plan.findUnique({
    where: { code: input.planCode }
  });

  if (!plan || !plan.isActive) {
    throw new AppError(404, "Active plan not found");
  }

  if (!plan.stripePriceId) {
    throw new AppError(400, "Selected plan is not configured for Stripe");
  }

  const existingSubscription = await prisma.subscription.findUnique({
    where: { organizationId }
  });

  const provider = getPaymentProvider();

  const successUrl =
    input.successUrl ||
    `${env.FRONTEND_URL}/dashboard/billing/success?session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl =
    input.cancelUrl || `${env.FRONTEND_URL}/dashboard/billing/cancel`;

  return provider.createCheckoutSession({
    organizationId: organization.id,
    organizationName: organization.name,
    customerEmail: organization.email || userEmail,
    stripeCustomerId: existingSubscription?.providerCustomerId ?? null,
    stripePriceId: plan.stripePriceId,
    planCode: plan.code,
    successUrl,
    cancelUrl
  });
}

export async function createPortalSession(
  organizationId: string,
  input: CreatePortalInput
) {
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId }
  });

  if (!subscription || !subscription.providerCustomerId) {
    throw new AppError(
      404,
      "No active billing customer found for this organization"
    );
  }

  const provider = getPaymentProvider();
  const returnUrl = input.returnUrl || `${env.FRONTEND_URL}/dashboard/billing`;

  return provider.createPortalSession(
    subscription.providerCustomerId,
    returnUrl
  );
}

export async function handleWebhookEvent(rawBody: Buffer, signature: string) {
  const provider = getPaymentProvider();

  let event: any;
  try {
    event = provider.constructWebhookEvent(rawBody, signature);
  } catch (err: any) {
    throw new AppError(400, `Webhook signature verification failed: ${err.message}`);
  }

  // Idempotency check: skip already successfully processed events
  const existingEvent = await prisma.paymentEvent.findUnique({
    where: { providerEventId: event.id }
  });

  if (existingEvent) {
    return { received: true, duplicate: true };
  }

  const obj = event.data?.object;
  let organizationId: string | undefined =
    obj?.metadata?.organizationId ||
    obj?.subscription_details?.metadata?.organizationId ||
    obj?.parent?.subscription_details?.metadata?.organizationId;

  let linkedSubscriptionId: string | undefined;
  let linkedInvoiceId: string | undefined;

  switch (event.type) {
    case "checkout.session.completed": {
      const planCode = obj?.metadata?.planCode;
      if (organizationId && planCode && obj?.subscription) {
        const plan = await prisma.plan.findUnique({
          where: { code: planCode }
        });

        if (plan) {
          const remoteSub: any = await provider.retrieveSubscription(
            obj.subscription as string
          );

          // Stripe 2025/2026 API compatibility
          const periodStartUnix =
            remoteSub.current_period_start ??
            remoteSub.items?.data?.[0]?.current_period_start ??
            Math.floor(Date.now() / 1000);

          const periodEndUnix =
            remoteSub.current_period_end ??
            remoteSub.items?.data?.[0]?.current_period_end ??
            Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;

          const sub = await prisma.subscription.upsert({
            where: { organizationId },
            create: {
              organizationId,
              planId: plan.id,
              status: "ACTIVE",
              provider: "STRIPE",
              providerCustomerId: obj.customer as string,
              providerSubId: obj.subscription as string,
              currentPeriodStart: new Date(periodStartUnix * 1000),
              currentPeriodEnd: new Date(periodEndUnix * 1000),
              cancelAtPeriodEnd: Boolean(remoteSub.cancel_at_period_end),
              canceledAt: null
            },
            update: {
              planId: plan.id,
              status: "ACTIVE",
              providerCustomerId: obj.customer as string,
              providerSubId: obj.subscription as string,
              currentPeriodStart: new Date(periodStartUnix * 1000),
              currentPeriodEnd: new Date(periodEndUnix * 1000),
              cancelAtPeriodEnd: Boolean(remoteSub.cancel_at_period_end),
              canceledAt: null
            }
          });

          linkedSubscriptionId = sub.id;
        }
      }
      break;
    }

    case "invoice.paid": {
      const stripeSubId =
        obj?.subscription || obj?.parent?.subscription_details?.subscription;
      const stripeCustomerId = obj?.customer as string | undefined;

      // Race condition safe lookup: try providerSubId, fallback to providerCustomerId or organizationId
      const sub = await prisma.subscription.findFirst({
        where: {
          OR: [
            ...(stripeSubId ? [{ providerSubId: stripeSubId as string }] : []),
            ...(stripeCustomerId ? [{ providerCustomerId: stripeCustomerId }] : []),
            ...(organizationId ? [{ organizationId }] : [])
          ]
        }
      });

      if (sub) {
        organizationId = organizationId || sub.organizationId;
        linkedSubscriptionId = sub.id;

        const dueDate = obj.due_date
          ? new Date(obj.due_date * 1000)
          : obj.period_end
            ? new Date(obj.period_end * 1000)
            : new Date();

        const paidAt = obj.status_transitions?.paid_at
          ? new Date(obj.status_transitions.paid_at * 1000)
          : new Date();

        const invoice = await prisma.invoice.upsert({
          where: { transactionId: obj.id },
          create: {
            organizationId: sub.organizationId,
            subscriptionId: sub.id,
            invoiceNumber: obj.number || obj.id,
            amount: (obj.amount_paid ?? 0) / 100,
            currency: (obj.currency ?? "usd").toUpperCase(),
            status: "PAID",
            dueDate,
            paidAt,
            transactionId: obj.id,
            metadata: {
              hostedInvoiceUrl: obj.hosted_invoice_url ?? null,
              invoicePdf: obj.invoice_pdf ?? null
            }
          },
          update: {
            subscriptionId: sub.id,
            amount: (obj.amount_paid ?? 0) / 100,
            status: "PAID",
            paidAt,
            metadata: {
              hostedInvoiceUrl: obj.hosted_invoice_url ?? null,
              invoicePdf: obj.invoice_pdf ?? null
            }
          }
        });

        linkedInvoiceId = invoice.id;
      }
      break;
    }

    case "invoice.payment_failed": {
      const stripeSubId =
        obj?.subscription || obj?.parent?.subscription_details?.subscription;
      const stripeCustomerId = obj?.customer as string | undefined;

      const sub = await prisma.subscription.findFirst({
        where: {
          OR: [
            ...(stripeSubId ? [{ providerSubId: stripeSubId as string }] : []),
            ...(stripeCustomerId ? [{ providerCustomerId: stripeCustomerId }] : []),
            ...(organizationId ? [{ organizationId }] : [])
          ]
        }
      });

      if (sub) {
        organizationId = organizationId || sub.organizationId;
        linkedSubscriptionId = sub.id;

        await prisma.subscription.update({
          where: { id: sub.id },
          data: { status: "PAST_DUE" }
        });

        const dueDate = obj.due_date
          ? new Date(obj.due_date * 1000)
          : new Date();

        const invoice = await prisma.invoice.upsert({
          where: { transactionId: obj.id },
          create: {
            organizationId: sub.organizationId,
            subscriptionId: sub.id,
            invoiceNumber: obj.number || obj.id,
            amount: (obj.amount_due ?? 0) / 100,
            currency: (obj.currency ?? "usd").toUpperCase(),
            status: "OPEN",
            dueDate,
            transactionId: obj.id,
            metadata: {
              hostedInvoiceUrl: obj.hosted_invoice_url ?? null,
              invoicePdf: obj.invoice_pdf ?? null
            }
          },
          update: {
            status: "OPEN",
            amount: (obj.amount_due ?? 0) / 100,
            metadata: {
              hostedInvoiceUrl: obj.hosted_invoice_url ?? null,
              invoicePdf: obj.invoice_pdf ?? null
            }
          }
        });

        linkedInvoiceId = invoice.id;
      }
      break;
    }

    case "customer.subscription.deleted": {
      if (obj?.id) {
        const sub = await prisma.subscription.findFirst({
          where: { providerSubId: obj.id }
        });

        if (sub) {
          organizationId = organizationId || sub.organizationId;
          linkedSubscriptionId = sub.id;

          await prisma.subscription.update({
            where: { id: sub.id },
            data: {
              status: "CANCELED",
              canceledAt: new Date()
            }
          });
        }
      }
      break;
    }

    default:
      break;
  }

  // Record event AFTER processing succeeds so failed events can be retried
  if (organizationId) {
    await prisma.paymentEvent.create({
      data: {
        organizationId,
        subscriptionId: linkedSubscriptionId ?? null,
        invoiceId: linkedInvoiceId ?? null,
        provider: "STRIPE",
        eventType: event.type,
        providerEventId: event.id,
        payload: event
      }
    });
  }

  return { received: true };
}