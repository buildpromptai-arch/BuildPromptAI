import { Router, type Request, type Response } from 'express';
import { db, getAllSettings, getSetting } from '../db.ts';
import { generateId, requireAuth, type AuthedRequest } from '../security.ts';
import { getStripeClient } from '../stripe.ts';

export const billingRouter = Router();

function getBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

billingRouter.get('/overview', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.user!.id;
  const wallet = db
    .prepare('SELECT balance, is_infinite, updated_at FROM credit_wallets WHERE user_id = ?')
    .get(userId);
  const subscription = db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
    .get(userId);
  const transactions = db
    .prepare('SELECT * FROM credit_transactions WHERE user_id = ? ORDER BY datetime(created_at) DESC LIMIT 100')
    .all(userId);
  const payments = db
    .prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY datetime(created_at) DESC LIMIT 50')
    .all(userId);
  const settings = getAllSettings();

  res.json({
    wallet,
    subscription,
    transactions,
    payments,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    plans: {
      free: {
        price: Number(settings.plan_free_price || 0),
        credits: Number(settings.plan_free_credits || 100),
        maxActive: Number(settings.plan_free_max_active || 2),
      },
      pro: {
        price: Number(settings.plan_pro_price || 29),
        credits: Number(settings.plan_pro_credits || 300),
        maxActive: Number(settings.plan_pro_max_active || 5),
      },
      business: {
        price: Number(settings.plan_business_price || 79),
        credits: Number(settings.plan_business_credits || 1000),
        maxActive: Number(settings.plan_business_max_active || 15),
      },
    },
    creditPacks: {
      small: {
        credits: Number(settings.credit_pack_small_credits || 50),
        price: Number(settings.credit_pack_small_price || 15),
      },
      medium: {
        credits: Number(settings.credit_pack_medium_credits || 150),
        price: Number(settings.credit_pack_medium_price || 39),
      },
      large: {
        credits: Number(settings.credit_pack_large_credits || 500),
        price: Number(settings.credit_pack_large_price || 99),
      },
    },
  });
});

billingRouter.post('/checkout-subscription', requireAuth, async (req: AuthedRequest, res: Response) => {
  const stripe = getStripeClient();
  if (!stripe) {
    res.status(503).json({
      error:
        'Stripe Checkout is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in AI Studio Secrets to enable verified live payments.',
    });
    return;
  }

  const plan = String(req.body?.plan || '');
  if (plan !== 'pro' && plan !== 'business') {
    res.status(400).json({ error: 'Select Pro or Business plan.' });
    return;
  }

  const priceDollars =
    plan === 'business'
      ? Number(getSetting('plan_business_price', '79'))
      : Number(getSetting('plan_pro_price', '29'));
  const configuredPriceId =
    plan === 'business' ? process.env.STRIPE_BUSINESS_PRICE_ID : process.env.STRIPE_PRO_PRICE_ID;

  const baseUrl = getBaseUrl(req);
  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: req.user!.email,
      line_items: [
        configuredPriceId
          ? { price: configuredPriceId, quantity: 1 }
          : {
              price_data: {
                currency: 'usd',
                unit_amount: Math.max(100, Math.round(priceDollars * 100)),
                recurring: { interval: 'month' },
                product_data: {
                  name: `BuildPromptAI ${plan.toUpperCase()} Plan`,
                  description:
                    plan === 'business'
                      ? 'Monthly Business credits, 15 active projects, watermark removal, priority service.'
                      : 'Monthly Pro credits, 5 active projects, watermark removal, priority queue.',
                },
              },
              quantity: 1,
            },
      ],
      metadata: {
        userId: req.user!.id,
        kind: 'subscription',
        planOrPack: plan,
      },
      success_url: `${baseUrl}/?checkout=success`,
      cancel_url: `${baseUrl}/?checkout=canceled`,
    });

    db.prepare(
      `INSERT INTO payments (id, user_id, stripe_session_id, kind, plan_or_pack, amount_cents, status, created_at)
       VALUES (?, ?, ?, 'subscription', ?, ?, 'pending', ?)`
    ).run(
      generateId('pay'),
      req.user!.id,
      session.id,
      plan,
      Math.round(priceDollars * 100),
      new Date().toISOString()
    );

    res.json({ url: session.url });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to start Stripe Checkout.';
    res.status(500).json({ error: msg });
  }
});

billingRouter.post('/checkout-credits', requireAuth, async (req: AuthedRequest, res: Response) => {
  const stripe = getStripeClient();
  if (!stripe) {
    res.status(503).json({
      error:
        'Stripe Checkout is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in AI Studio Secrets to enable credit pack purchases.',
    });
    return;
  }

  const packKey = String(req.body?.packKey || '');
  if (!['small', 'medium', 'large'].includes(packKey)) {
    res.status(400).json({ error: 'Invalid credit pack.' });
    return;
  }

  const credits = Number(getSetting(`credit_pack_${packKey}_credits`, '50'));
  const priceDollars = Number(getSetting(`credit_pack_${packKey}_price`, '15'));
  const baseUrl = getBaseUrl(req);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: req.user!.email,
      line_items: [
        {
          price_data: {
            currency: 'usd',
            unit_amount: Math.max(100, Math.round(priceDollars * 100)),
            product_data: {
              name: `BuildPromptAI ${credits} Credits Pack`,
              description: `${credits} build credits added to your BuildPromptAI wallet upon verified payment.`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        userId: req.user!.id,
        kind: 'credits',
        planOrPack: `${credits} Credits (${packKey})`,
        credits: String(credits),
      },
      success_url: `${baseUrl}/?checkout=success`,
      cancel_url: `${baseUrl}/?checkout=canceled`,
    });

    db.prepare(
      `INSERT INTO payments (id, user_id, stripe_session_id, kind, plan_or_pack, amount_cents, status, created_at)
       VALUES (?, ?, ?, 'credits', ?, ?, 'pending', ?)`
    ).run(
      generateId('pay'),
      req.user!.id,
      session.id,
      `${credits} Credits`,
      Math.round(priceDollars * 100),
      new Date().toISOString()
    );

    res.json({ url: session.url });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to start Stripe Checkout.';
    res.status(500).json({ error: msg });
  }
});

billingRouter.post('/portal', requireAuth, async (req: AuthedRequest, res: Response) => {
  const stripe = getStripeClient();
  if (!stripe) {
    res.status(503).json({ error: 'Stripe Billing Portal requires STRIPE_SECRET_KEY.' });
    return;
  }

  const sub = db
    .prepare('SELECT stripe_customer_id FROM subscriptions WHERE user_id = ?')
    .get(req.user!.id) as { stripe_customer_id: string } | undefined;

  if (!sub?.stripe_customer_id) {
    res.status(400).json({ error: 'No active Stripe customer billing profile found.' });
    return;
  }

  try {
    const portal = await stripe.billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: `${getBaseUrl(req)}/`,
    });
    res.json({ url: portal.url });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to open Stripe Billing Portal.';
    res.status(500).json({ error: msg });
  }
});
