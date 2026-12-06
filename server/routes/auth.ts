import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { db, getAllSettings, getSetting, setSetting } from '../db.ts';
import { isSmtpConfigured, sendPlatformEmail } from '../mailer.ts';
import {
  clearSessionCookie,
  createRateLimiter,
  createSession,
  generateId,
  hashPassword,
  hashToken,
  parseSessionTokenFromRequest,
  requireAuth,
  setSessionCookie,
  timingSafeCompare,
  verifyPassword,
  writeAuditLog,
  type AuthedRequest,
} from '../security.ts';

export const authRouter = Router();

const authLimiter = createRateLimiter(15 * 60 * 1000, 40, 'auth');

function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function getFullUserPayload(userId: string) {
  const user = db
    .prepare(
      `SELECT u.id, u.email, u.username, u.role, u.email_verified, u.google_id, u.created_at,
              p.display_name, p.avatar_url, p.bio, p.company, p.theme_preference,
              p.notify_progress, p.notify_messages, p.notify_published, p.notify_billing,
              p.privacy_public_profile, p.disable_watermark, p.pending_email,
              w.balance as credit_balance, w.is_infinite as credit_is_infinite,
              s.plan as subscription_plan, s.status as subscription_status,
              s.current_period_end, s.cancel_at_period_end
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN credit_wallets w ON w.user_id = u.id
       LEFT JOIN subscriptions s ON s.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!user) return null;

  const unreadNotif = db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(userId) as { cnt: number };

  return {
    ...user,
    unread_notifications: unreadNotif.cnt,
  };
}

function isEmailAuthorizedOwnerOrStaff(email: string): 'owner' | 'staff' | null {
  const lower = email.trim().toLowerCase();
  const envOwner = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (envOwner && envOwner === lower) return 'owner';

  try {
    const owners = JSON.parse(getSetting('authorized_owner_emails', '[]')) as string[];
    if (owners.map((e) => e.toLowerCase()).includes(lower)) return 'owner';
  } catch {
    // ignore
  }
  try {
    const staff = JSON.parse(getSetting('authorized_staff_emails', '[]')) as string[];
    if (staff.map((e) => e.toLowerCase()).includes(lower)) return 'staff';
  } catch {
    // ignore
  }
  return null;
}

authRouter.get('/bootstrap-status', (_req: Request, res: Response) => {
  const ownerCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'owner'`).get() as { cnt: number }
  ).cnt;
  const settings = getAllSettings();
  const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);

  res.json({
    hasOwner: ownerCount > 0,
    ownerSetupKeyRequired: Boolean(process.env.OWNER_SETUP_KEY),
    googleOAuthConfigured: googleConfigured,
    stripeConfigured,
    smtpConfigured: isSmtpConfigured(),
    branding: {
      appName: settings.app_name || 'BuildPromptAI',
      tagline: settings.tagline || 'Your idea. Our build. Your website.',
      supportEmail: settings.support_email || '',
      watermarkText: settings.watermark_text || 'Built with BuildPromptAI',
      watermarkEnabledGlobally: settings.watermark_enabled_globally !== 'false',
    },
    pricing: {
      starterCredits: Number(settings.starter_credits || 100),
      creditCosts: {
        small: Number(settings.credit_cost_small || 10),
        medium: Number(settings.credit_cost_medium || 25),
        large: Number(settings.credit_cost_large || 50),
        custom: Number(settings.credit_cost_custom || 0),
      },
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
    },
  });
});

authRouter.post('/register', authLimiter, async (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.displayName || '').trim() || username;

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!username || !/^[a-z0-9_.-]{3,28}$/.test(username)) {
    res.status(400).json({
      error: 'Username must be 3-28 characters and use only letters, numbers, underscores, dots, or hyphens.',
    });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
    .get(email, username) as { id: string } | undefined;

  if (existing) {
    res.status(409).json({ error: 'An account with that email or username already exists.' });
    return;
  }

  const passwordHash = await hashPassword(password);
  const userId = generateId('usr');
  const now = new Date().toISOString();
  const verificationToken = crypto.randomBytes(24).toString('hex');
  const starterCredits = Math.max(0, Number(getSetting('starter_credits', '100')) || 100);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, username, password_hash, role, email_verified, verification_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'customer', 0, ?, ?, ?)`
    ).run(userId, email, username, passwordHash, verificationToken, now, now);

    db.prepare(
      `INSERT INTO user_profiles (user_id, display_name, updated_at)
       VALUES (?, ?, ?)`
    ).run(userId, displayName.slice(0, 60), now);

    db.prepare(
      `INSERT INTO credit_wallets (user_id, balance, is_infinite, updated_at)
       VALUES (?, ?, 0, ?)`
    ).run(userId, starterCredits, now);

    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
       VALUES (?, ?, NULL, 'signup_bonus', ?, ?, ?, ?)`
    ).run(
      generateId('ctx'),
      userId,
      starterCredits,
      starterCredits,
      `Welcome credit gift (+${starterCredits} credits)`,
      now
    );

    db.prepare(
      `INSERT INTO subscriptions (id, user_id, plan, status, updated_at)
       VALUES (?, ?, 'free', 'active', ?)`
    ).run(generateId('sub'), userId, now);
  });
  tx();

  const baseUrl = getAppBaseUrl(req);
  const verifyLink = `${baseUrl}/?verifyToken=${verificationToken}`;
  const mailResult = await sendPlatformEmail(
    email,
    'Verify your BuildPromptAI email',
    `Welcome to BuildPromptAI! Verify your email by opening: ${verifyLink}`
  );

  const rawSessionToken = createSession(userId, req);
  setSessionCookie(res, req, rawSessionToken);
  writeAuditLog(userId, email, 'user_registered', 'user', userId, 'Email registration', req.ip || '');

  res.status(201).json({
    token: rawSessionToken,
    user: getFullUserPayload(userId),
    emailVerificationSent: mailResult.sent,
    previewVerificationToken: !mailResult.sent ? verificationToken : undefined,
  });
});

authRouter.post('/login', authLimiter, async (req: Request, res: Response) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!identifier || !password) {
    res.status(400).json({ error: 'Email/username and password are required.' });
    return;
  }

  const user = db
    .prepare('SELECT id, email, password_hash, role FROM users WHERE email = ? OR username = ?')
    .get(identifier, identifier) as
    | { id: string; email: string; password_hash: string | null; role: string }
    | undefined;

  if (!user || !user.password_hash) {
    res.status(401).json({
      error: user
        ? 'This account uses Google Sign-In. Please sign in with Google or reset your password.'
        : 'Invalid email/username or password.',
    });
    return;
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Invalid email/username or password.' });
    return;
  }

  const rawSessionToken = createSession(user.id, req);
  setSessionCookie(res, req, rawSessionToken);
  writeAuditLog(user.id, user.email, 'user_logged_in', 'user', user.id, 'Password login', req.ip || '');

  res.json({
    token: rawSessionToken,
    user: getFullUserPayload(user.id),
  });
});

authRouter.post('/logout', (req: Request, res: Response) => {
  const token = parseSessionTokenFromRequest(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const payload = getFullUserPayload(req.user!.id);
  if (!payload) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: payload });
});

authRouter.post('/verify-email', (req: Request, res: Response) => {
  const token = String(req.body?.token || '').trim();
  if (!token) {
    res.status(400).json({ error: 'Verification token is required.' });
    return;
  }

  const user = db
    .prepare('SELECT id, email FROM users WHERE verification_token = ?')
    .get(token) as { id: string; email: string } | undefined;

  if (!user) {
    res.status(400).json({ error: 'Invalid or expired verification token.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE users SET email_verified = 1, verification_token = NULL, updated_at = ? WHERE id = ?'
  ).run(now, user.id);

  writeAuditLog(user.id, user.email, 'email_verified', 'user', user.id, 'Email verified', req.ip || '');
  res.json({ ok: true, user: getFullUserPayload(user.id) });
});

authRouter.post('/resend-verification', requireAuth, async (req: AuthedRequest, res: Response) => {
  const userId = req.user!.id;
  const user = db.prepare('SELECT email, email_verified FROM users WHERE id = ?').get(userId) as {
    email: string;
    email_verified: number;
  };
  if (user.email_verified === 1) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }

  const verificationToken = crypto.randomBytes(24).toString('hex');
  db.prepare('UPDATE users SET verification_token = ?, updated_at = ? WHERE id = ?').run(
    verificationToken,
    new Date().toISOString(),
    userId
  );

  const verifyLink = `${getAppBaseUrl(req)}/?verifyToken=${verificationToken}`;
  const mailResult = await sendPlatformEmail(
    user.email,
    'Verify your BuildPromptAI email',
    `Verify your email by opening: ${verifyLink}`
  );

  res.json({
    ok: true,
    emailSent: mailResult.sent,
    previewVerificationToken: !mailResult.sent ? verificationToken : undefined,
  });
});

authRouter.post('/forgot-password', authLimiter, async (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Email address is required.' });
    return;
  }

  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email) as
    | { id: string; email: string }
    | undefined;

  if (!user) {
    res.json({ ok: true, message: 'If an account matches that email, a reset link has been generated.' });
    return;
  }

  const resetToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET reset_token = ?, reset_expires_at = ?, updated_at = ? WHERE id = ?').run(
    resetToken,
    expiresAt,
    new Date().toISOString(),
    user.id
  );

  const resetLink = `${getAppBaseUrl(req)}/?resetToken=${resetToken}`;
  const mailResult = await sendPlatformEmail(
    user.email,
    'BuildPromptAI Password Reset',
    `Reset your password using this link (expires in 1 hour): ${resetLink}`
  );

  res.json({
    ok: true,
    emailSent: mailResult.sent,
    message: mailResult.sent
      ? 'Password reset instructions have been sent to your email.'
      : 'SMTP is not configured on this server. Use the generated recovery code below to reset your password.',
    previewResetToken: !mailResult.sent ? resetToken : undefined,
  });
});

authRouter.post('/reset-password', authLimiter, async (req: Request, res: Response) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!token || newPassword.length < 8) {
    res.status(400).json({ error: 'Valid reset token and password (8+ characters) are required.' });
    return;
  }

  const now = new Date().toISOString();
  const user = db
    .prepare('SELECT id, email FROM users WHERE reset_token = ? AND reset_expires_at > ?')
    .get(token, now) as { id: string; email: string } | undefined;

  if (!user) {
    res.status(400).json({ error: 'Invalid or expired password reset token.' });
    return;
  }

  const passwordHash = await hashPassword(newPassword);
  db.transaction(() => {
    db.prepare(
      'UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL, updated_at = ? WHERE id = ?'
    ).run(passwordHash, now, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  })();

  writeAuditLog(user.id, user.email, 'password_reset', 'user', user.id, 'Password reset completed', req.ip || '');
  res.json({ ok: true });
});

// Secure First-Run Owner Setup / Claim (locks permanently once first owner exists)
authRouter.post('/claim-owner', requireAuth, (req: AuthedRequest, res: Response) => {
  const ownerCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'owner'`).get() as { cnt: number }
  ).cnt;
  if (ownerCount > 0) {
    res.status(403).json({ error: 'Platform owner has already been established.' });
    return;
  }

  const requiredSetupKey = process.env.OWNER_SETUP_KEY || '';
  if (requiredSetupKey) {
    const provided = String(req.body?.setupKey || '');
    if (!provided || !timingSafeCompare(provided, requiredSetupKey)) {
      res.status(403).json({ error: 'Invalid owner setup key.' });
      return;
    }
  }

  const user = req.user!;
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare(`UPDATE users SET role = 'owner', updated_at = ? WHERE id = ?`).run(now, user.id);
    db.prepare(`UPDATE credit_wallets SET is_infinite = 1, updated_at = ? WHERE user_id = ?`).run(now, user.id);

    const existingOwners = (() => {
      try {
        return JSON.parse(getSetting('authorized_owner_emails', '[]')) as string[];
      } catch {
        return [];
      }
    })();
    if (!existingOwners.includes(user.email.toLowerCase())) {
      existingOwners.push(user.email.toLowerCase());
      setSetting('authorized_owner_emails', JSON.stringify(existingOwners));
    }
    if (!getSetting('support_email', '')) {
      setSetting('support_email', user.email.toLowerCase());
    }
  })();

  writeAuditLog(
    user.id,
    user.email,
    'owner_claimed',
    'user',
    user.id,
    'Initial platform owner setup completed',
    req.ip || ''
  );

  res.json({ ok: true, user: getFullUserPayload(user.id) });
});

// Google OAuth 2.0 Popup Flow
authRouter.get('/google/url', (req: Request, res: Response) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    res.status(503).json({
      error:
        'Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in AI Studio Secrets.',
    });
    return;
  }

  const redirectUri = `${getAppBaseUrl(req)}/auth/google/callback`;
  const state = crypto.randomBytes(16).toString('hex');

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });

  res.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri,
  });
});

export async function handleGoogleOAuthCallback(req: Request, res: Response): Promise<void> {
  const code = String(req.query.code || '');
  const oauthError = String(req.query.error || '');

  if (oauthError || !code) {
    res.status(400).send(`
      <html><body style="font-family:sans-serif;background:#0B0D12;color:#F8FAFC;padding:2rem;">
        <h2>Google Sign-In Cancelled</h2>
        <p>${oauthError || 'No authorization code received.'}</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: ${JSON.stringify(oauthError || 'Cancelled')} }, '*');
            setTimeout(() => window.close(), 800);
          }
        </script>
      </body></html>
    `);
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    res.status(500).send('Google OAuth credentials are not configured on the server.');
    return;
  }

  const redirectUri = `${getAppBaseUrl(req)}/auth/google/callback`;

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = (await tokenRes.json()) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Failed to exchange Google OAuth code.');
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = (await userInfoRes.json()) as {
      id: string;
      email: string;
      verified_email?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.email || profile.verified_email === false) {
      throw new Error('Google account must have a verified email address.');
    }

    const email = profile.email.trim().toLowerCase();
    const now = new Date().toISOString();
    let userRow = db
      .prepare('SELECT id, role FROM users WHERE google_id = ? OR email = ?')
      .get(profile.id, email) as { id: string; role: 'customer' | 'staff' | 'owner' } | undefined;

    const authorizedRole = isEmailAuthorizedOwnerOrStaff(email);

    let userId: string;
    if (userRow) {
      userId = userRow.id;
      const nextRole =
        authorizedRole === 'owner'
          ? 'owner'
          : authorizedRole === 'staff' && userRow.role === 'customer'
            ? 'staff'
            : userRow.role;

      db.transaction(() => {
        db.prepare(
          'UPDATE users SET google_id = COALESCE(google_id, ?), email_verified = 1, role = ?, updated_at = ? WHERE id = ?'
        ).run(profile.id, nextRole, now, userId);

        if (profile.picture) {
          db.prepare(
            `UPDATE user_profiles
             SET avatar_url = CASE WHEN avatar_url = '' OR avatar_url IS NULL THEN ? ELSE avatar_url END,
                 updated_at = ?
             WHERE user_id = ?`
          ).run(profile.picture, now, userId);
        }

        if (nextRole === 'owner' || nextRole === 'staff') {
          db.prepare('UPDATE credit_wallets SET is_infinite = 1, updated_at = ? WHERE user_id = ?').run(
            now,
            userId
          );
          if (nextRole === 'owner' && !getSetting('support_email', '')) {
            setSetting('support_email', email);
          }
        }
      })();
    } else {
      userId = generateId('usr');
      const baseUsername = email.split('@')[0].replace(/[^a-z0-9_.-]/g, '').slice(0, 20) || 'user';
      let candidateUsername = baseUsername;
      let attempt = 0;
      while (db.prepare('SELECT id FROM users WHERE username = ?').get(candidateUsername)) {
        attempt++;
        candidateUsername = `${baseUsername.slice(0, 18)}${crypto.randomInt(10, 999)}`;
        if (attempt > 10) {
          candidateUsername = `user_${crypto.randomBytes(4).toString('hex')}`;
          break;
        }
      }

      const role = authorizedRole || 'customer';
      const starterCredits = Math.max(0, Number(getSetting('starter_credits', '100')) || 100);
      const isInfinite = role === 'owner' || role === 'staff' ? 1 : 0;

      db.transaction(() => {
        db.prepare(
          `INSERT INTO users (id, email, username, google_id, role, email_verified, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        ).run(userId, email, candidateUsername, profile.id, role, now, now);

        db.prepare(
          `INSERT INTO user_profiles (user_id, display_name, avatar_url, updated_at)
           VALUES (?, ?, ?, ?)`
        ).run(userId, (profile.name || candidateUsername).slice(0, 60), profile.picture || '', now);

        db.prepare(
          `INSERT INTO credit_wallets (user_id, balance, is_infinite, updated_at)
           VALUES (?, ?, ?, ?)`
        ).run(userId, starterCredits, isInfinite, now);

        db.prepare(
          `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
           VALUES (?, ?, NULL, 'signup_bonus', ?, ?, ?, ?)`
        ).run(
          generateId('ctx'),
          userId,
          starterCredits,
          starterCredits,
          `Welcome credit gift (+${starterCredits} credits)`,
          now
        );

        db.prepare(
          `INSERT INTO subscriptions (id, user_id, plan, status, updated_at)
           VALUES (?, ?, 'free', 'active', ?)`
        ).run(generateId('sub'), userId, now);

        if (role === 'owner' && !getSetting('support_email', '')) {
          setSetting('support_email', email);
        }
      })();
    }

    const rawSessionToken = createSession(userId, req);
    setSessionCookie(res, req, rawSessionToken);
    writeAuditLog(userId, email, 'google_oauth_login', 'user', userId, 'Google Sign-In', req.ip || '');

    res.send(`
      <html>
        <body style="font-family:sans-serif;background:#0B0D12;color:#F8FAFC;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
          <div style="text-align:center;">
            <p style="font-size:16px;font-weight:600;">Signed in with Google</p>
            <p style="font-size:13px;color:#94A3B8;">Returning to BuildPromptAI...</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', token: ${JSON.stringify(rawSessionToken)} }, '*');
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
        </body>
      </html>
    `);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google authentication failed.';
    res.status(500).send(`
      <html><body style="font-family:sans-serif;background:#0B0D12;color:#F8FAFC;padding:2rem;">
        <h2>Google Sign-In Failed</h2>
        <p>${message}</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: ${JSON.stringify(message)} }, '*');
          }
        </script>
      </body></html>
    `);
  }
}
