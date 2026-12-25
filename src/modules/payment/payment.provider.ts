export interface CheckoutParams {
  organizationId: string;
  organizationName: string;
  customerEmail: string;
  stripeCustomerId?: string | null;
  stripePriceId: string;
  planCode: string;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentProvider {
  createCheckoutSession(
    params: CheckoutParams
  ): Promise<{ sessionId: string; url: string }>;
  createPortalSession(
    customerId: string,
    returnUrl: string
  ): Promise<{ url: string }>;
  retrieveSubscription(subscriptionId: string): Promise<any>;
  constructWebhookEvent(rawBody: Buffer, signature: string): any;
}