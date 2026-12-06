import Stripe from 'stripe';
import { db, getSetting } from './db.ts';
import { createUserNotification, notifyAllOwnersAndStaff } from './notifications.ts';
import { broadcastToUser } from './realtime.ts';
import { generateId, writeAuditLog } from './security.ts';

export function getStripeClient(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return null;
  return new Stripe(secretKey);
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function handleStripeWebhookEvent(rawBody: Buffer, signature: string): { ok: boolean; error?: string } {
  const stripe = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripe || !webhookSecret) {
    return { ok: false, error: 'Stripe webhook is not configured.' };
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid signature';
    return { ok: false, error: msg };
  }

  const now = new Date().toISOString();

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.userId;
    const kind = session.metadata?.kind;
    const planOrPack = session.metadata?.planOrPack || '';
    if (!userId || !kind) return { ok: true };

    const existing = db
      .prepare('SELECT id, status FROM payments WHERE stripe_session_id = ?')
      .get(session.id) as { id: string; status: string } | undefined;

    if (existing && existing.status === 'succeeded') {
      return { ok: true }; // Idempotent webhook guard
    }

    const tx = db.transaction(() => {
      if (existing) {
        db.prepare(
          `UPDATE payments SET status = 'succeeded', stripe_payment_intent_id = ? WHERE id = ?`
        ).run(String(session.payment_intent || ''), existing.id);
      } else {
        db.prepare(
          `INSERT INTO payments (id, user_id, stripe_session_id, stripe_payment_intent_id, kind, plan_or_pack, amount_cents, currency, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'succeeded', ?)`
        ).run(
          generateId('pay'),
          userId,
          session.id,
          String(session.payment_intent || ''),
          kind,
          planOrPack,
          session.amount_total || 0,
          session.currency || 'usd',
          now
        );
      }

      if (kind === 'subscription' && (planOrPack === 'pro' || planOrPack === 'business')) {
        const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO subscriptions (id, user_id, plan, status, stripe_customer_id, stripe_subscription_id, current_period_end, cancel_at_period_end, updated_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?, 0, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             plan = excluded.plan,
             status = 'active',
             stripe_customer_id = excluded.stripe_customer_id,
             stripe_subscription_id = excluded.stripe_subscription_id,
             current_period_end = excluded.current_period_end,
             cancel_at_period_end = 0,
             updated_at = excluded.updated_at`
        ).run(
          generateId('sub'),
          userId,
          planOrPack,
          String(session.customer || ''),
          String(session.subscription || ''),
          periodEnd,
          now
        );

        const grantCredits =
          planOrPack === 'business'
            ? Number(getSetting('plan_business_credits', '1000'))
            : Number(getSetting('plan_pro_credits', '300'));

        const wallet = db
          .prepare('SELECT balance, is_infinite FROM credit_wallets WHERE user_id = ?')
          .get(userId) as { balance: number; is_infinite: number } | undefined;

        const nextBalance = (wallet?.balance || 0) + grantCredits;
        db.prepare(
          'UPDATE credit_wallets SET balance = ?, updated_at = ? WHERE user_id = ?'
        ).run(nextBalance, now, userId);

        db.prepare(
          `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
           VALUES (?, ?, NULL, 'monthly_grant', ?, ?, ?, ?)`
        ).run(
          generateId('ctx'),
          userId,
          grantCredits,
          nextBalance,
          `${planOrPack.toUpperCase()} subscription activated (+${grantCredits} credits)`,
          now
        );
      } else if (kind === 'credits') {
        const creditsToAdd = Number(session.metadata?.credits || 0);
        if (creditsToAdd > 0) {
          const wallet = db
            .prepare('SELECT balance FROM credit_wallets WHERE user_id = ?')
            .get(userId) as { balance: number } | undefined;
          const nextBalance = (wallet?.balance || 0) + creditsToAdd;
          db.prepare(
            'UPDATE credit_wallets SET balance = ?, updated_at = ? WHERE user_id = ?'
          ).run(nextBalance, now, userId);

          db.prepare(
            `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
             VALUES (?, ?, NULL, 'purchased', ?, ?, ?, ?)`
          ).run(
            generateId('ctx'),
            userId,
            creditsToAdd,
            nextBalance,
            `Purchased ${creditsToAdd} credits (${planOrPack})`,
            now
          );
        }
      }
    });

    tx();

    broadcastToUser(userId, { type: 'billing:updated' });
    createUserNotification({
      userId,
      type: 'billing',
      category: 'billing',
      title: kind === 'subscription' ? 'Subscription Activated' : 'Credits Added',
      body:
        kind === 'subscription'
          ? `Your ${planOrPack.toUpperCase()} plan is now active and monthly credits have been added.`
          : `Your credit purchase (${planOrPack}) has been credited to your wallet.`,
      linkPath: 'billing',
    });

    notifyAllOwnersAndStaff({
      type: 'payment',
      title: 'Payment Received',
      body: `Customer payment succeeded for ${kind}: ${planOrPack}.`,
      linkPath: 'admin/subscriptions',
    });

    writeAuditLog(userId, '', 'stripe_payment_succeeded', kind, session.id, planOrPack);
  } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
    const sub = event.data.object as Stripe.Subscription;
    const stripeSubId = sub.id;
    const existingSub = db
      .prepare('SELECT user_id, plan FROM subscriptions WHERE stripe_subscription_id = ?')
      .get(stripeSubId) as { user_id: string; plan: string } | undefined;

    if (existingSub) {
      const nextStatus =
        event.type === 'customer.subscription.deleted'
          ? 'canceled'
          : sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due'
            ? sub.status
            : 'canceled';
      const nextPlan = event.type === 'customer.subscription.deleted' ? 'free' : existingSub.plan;
      const periodEndSec = (sub as unknown as { current_period_end?: number }).current_period_end;
      const periodEnd = periodEndSec ? new Date(periodEndSec * 1000).toISOString() : '';

      db.prepare(
        `UPDATE subscriptions
         SET plan = ?, status = ?, current_period_end = ?, cancel_at_period_end = ?, updated_at = ?
         WHERE user_id = ?`
      ).run(nextPlan, nextStatus, periodEnd, sub.cancel_at_period_end ? 1 : 0, now, existingSub.user_id);

      if (nextPlan === 'free') {
        db.prepare('UPDATE user_profiles SET disable_watermark = 0, updated_at = ? WHERE user_id = ?').run(
          now,
          existingSub.user_id
        );
      }

      broadcastToUser(existingSub.user_id, { type: 'billing:updated' });
      createUserNotification({
        userId: existingSub.user_id,
        type: 'billing',
        category: 'billing',
        title: 'Subscription Updated',
        body: `Your subscription status is now ${nextStatus} (${nextPlan.toUpperCase()}).`,
        linkPath: 'billing',
      });
    }
  }

  return { ok: true };
}
