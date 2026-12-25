import Stripe from "stripe";
import type { CheckoutParams, PaymentProvider } from "./payment.provider.js";

export class StripePaymentProvider implements PaymentProvider {
  private stripe: Stripe;
  private webhookSecret: string;

  constructor(secretKey: string, webhookSecret: string) {
    this.stripe = new Stripe(secretKey, {
      apiVersion: "2026-12-16.endive" as any
    });
    this.webhookSecret = webhookSecret;
  }

  async createCheckoutSession(params: CheckoutParams) {
    const session = await this.stripe.checkout.sessions.create({
      mode: "subscription",
      ...(params.stripeCustomerId
        ? { customer: params.stripeCustomerId }
        : { customer_email: params.customerEmail }),
      line_items: [{ price: params.stripePriceId, quantity: 1 }],
      success_url: params.successUrl,
      cancel_url: params.cancelUrl,
      metadata: {
        organizationId: params.organizationId,
        planCode: params.planCode
      },
      subscription_data: {
        metadata: {
          organizationId: params.organizationId,
          planCode: params.planCode
        }
      }
    });

    if (!session.url) {
      throw new Error("Stripe failed to return a checkout session URL");
    }

    return { sessionId: session.id, url: session.url };
  }

  async createPortalSession(customerId: string, returnUrl: string) {
    const session = await this.stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl
    });
    return { url: session.url };
  }

  async retrieveSubscription(subscriptionId: string) {
    return this.stripe.subscriptions.retrieve(subscriptionId);
  }

  constructWebhookEvent(rawBody: Buffer, signature: string) {
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      this.webhookSecret
    );
  }
}