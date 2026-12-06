import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import multer from 'multer';
import { AVATARS_DIR, db } from '../db.ts';
import { sendPlatformEmail } from '../mailer.ts';
import { notifyAllOwnersAndStaff } from '../notifications.ts';
import { broadcastToOwners } from '../realtime.ts';
import {
  clearSessionCookie,
  generateId,
  hashPassword,
  requireAuth,
  resolveSafeFilePath,
  verifyPassword,
  writeAuditLog,
  type AuthedRequest,
} from '../security.ts';

export const accountRouter = Router();

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, AVATARS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `${(req as AuthedRequest).user!.id}_${Date.now()}${ext}`);
  },
});

const avatarUpload = multer({
  storage: avatarStorage,
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      cb(new Error('Only PNG, JPG, JPEG, or WEBP avatars are allowed.'));
      return;
    }
    cb(null, true);
  },
});

accountRouter.patch('/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.user!.id;
  const now = new Date().toISOString();

  if (typeof req.body?.username === 'string') {
    const nextUsername = req.body.username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,28}$/.test(nextUsername)) {
      res.status(400).json({ error: 'Invalid username format (3-28 alphanumeric/._- characters).' });
      return;
    }
    const dup = db
      .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
      .get(nextUsername, userId) as { id: string } | undefined;
    if (dup) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }
    db.prepare('UPDATE users SET username = ?, updated_at = ? WHERE id = ?').run(nextUsername, now, userId);
  }

  const currentProfile = db
    .prepare('SELECT * FROM user_profiles WHERE user_id = ?')
    .get(userId) as Record<string, unknown>;

  const displayName =
    typeof req.body?.displayName === 'string'
      ? req.body.displayName.trim().slice(0, 60) || String(currentProfile.display_name)
      : String(currentProfile.display_name);
  const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 400) : String(currentProfile.bio || '');
  const company =
    typeof req.body?.company === 'string'
      ? req.body.company.trim().slice(0, 100)
      : String(currentProfile.company || '');

  const themePreference = ['dark', 'light', 'system'].includes(req.body?.themePreference)
    ? String(req.body.themePreference)
    : String(currentProfile.theme_preference || 'dark');

  const notifyProgress =
    typeof req.body?.notifyProgress === 'boolean'
      ? req.body.notifyProgress
        ? 1
        : 0
      : Number(currentProfile.notify_progress ?? 1);
  const notifyMessages =
    typeof req.body?.notifyMessages === 'boolean'
      ? req.body.notifyMessages
        ? 1
        : 0
      : Number(currentProfile.notify_messages ?? 1);
  const notifyPublished =
    typeof req.body?.notifyPublished === 'boolean'
      ? req.body.notifyPublished
        ? 1
        : 0
      : Number(currentProfile.notify_published ?? 1);
  const notifyBilling =
    typeof req.body?.notifyBilling === 'boolean'
      ? req.body.notifyBilling
        ? 1
        : 0
      : Number(currentProfile.notify_billing ?? 1);
  const privacyPublicProfile =
    typeof req.body?.privacyPublicProfile === 'boolean'
      ? req.body.privacyPublicProfile
        ? 1
        : 0
      : Number(currentProfile.privacy_public_profile ?? 0);

  db.prepare(
    `UPDATE user_profiles
     SET display_name = ?, bio = ?, company = ?, theme_preference = ?,
         notify_progress = ?, notify_messages = ?, notify_published = ?, notify_billing = ?,
         privacy_public_profile = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(
    displayName,
    bio,
    company,
    themePreference,
    notifyProgress,
    notifyMessages,
    notifyPublished,
    notifyBilling,
    privacyPublicProfile,
    now,
    userId
  );

  res.json({ ok: true });
});

accountRouter.post('/avatar', requireAuth, avatarUpload.single('avatar'), (req: AuthedRequest, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please choose an image file.' });
    return;
  }
  const url = `/api/account/avatars/${req.file.filename}`;
  db.prepare('UPDATE user_profiles SET avatar_url = ?, updated_at = ? WHERE user_id = ?').run(
    url,
    new Date().toISOString(),
    req.user!.id
  );
  res.json({ avatarUrl: url });
});

accountRouter.get('/avatars/:filename', (req, res) => {
  const safe = resolveSafeFilePath(AVATARS_DIR, String(req.params.filename));
  if (!safe || !fs.existsSync(safe)) {
    res.status(404).end();
    return;
  }
  res.sendFile(safe);
});

accountRouter.post('/request-email-change', requireAuth, async (req: AuthedRequest, res: Response) => {
  const newEmail = String(req.body?.newEmail || '').trim().toLowerCase();
  if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  const dup = db
    .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
    .get(newEmail, req.user!.id) as { id: string } | undefined;
  if (dup) {
    res.status(409).json({ error: 'That email address is already registered to another account.' });
    return;
  }

  const token = crypto.randomBytes(20).toString('hex');
  db.prepare(
    'UPDATE user_profiles SET pending_email = ?, email_change_token = ?, updated_at = ? WHERE user_id = ?'
  ).run(newEmail, token, new Date().toISOString(), req.user!.id);

  const mailRes = await sendPlatformEmail(
    newEmail,
    'Confirm your new BuildPromptAI email',
    `Confirm your email update using verification code: ${token}`
  );

  res.json({
    ok: true,
    emailSent: mailRes.sent,
    previewCode: !mailRes.sent ? token : undefined,
  });
});

accountRouter.post('/confirm-email-change', requireAuth, (req: AuthedRequest, res: Response) => {
  const code = String(req.body?.code || '').trim();
  const profile = db
    .prepare('SELECT pending_email, email_change_token FROM user_profiles WHERE user_id = ?')
    .get(req.user!.id) as { pending_email: string; email_change_token: string } | undefined;

  if (!profile || !profile.pending_email || !profile.email_change_token || profile.email_change_token !== code) {
    res.status(400).json({ error: 'Invalid or expired email verification code.' });
    return;
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare('UPDATE users SET email = ?, email_verified = 1, updated_at = ? WHERE id = ?').run(
      profile.pending_email,
      now,
      req.user!.id
    );
    db.prepare(
      `UPDATE user_profiles SET pending_email = '', email_change_token = '', updated_at = ? WHERE user_id = ?`
    ).run(now, req.user!.id);
  })();

  writeAuditLog(req.user!.id, profile.pending_email, 'email_changed', 'user', req.user!.id, 'Verified email update');
  res.json({ ok: true, email: profile.pending_email });
});

accountRouter.post('/change-password', requireAuth, async (req: AuthedRequest, res: Response) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    return;
  }

  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as {
    password_hash: string | null;
  };
  if (user.password_hash) {
    const valid = await verifyPassword(currentPassword, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
  }

  const nextHash = await hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    nextHash,
    new Date().toISOString(),
    req.user!.id
  );
  res.json({ ok: true });
});

accountRouter.patch('/customization', requireAuth, (req: AuthedRequest, res: Response) => {
  const disableWatermark = Boolean(req.body?.disableWatermark);
  const sub = db
    .prepare('SELECT plan, status FROM subscriptions WHERE user_id = ?')
    .get(req.user!.id) as { plan: string; status: string } | undefined;

  const isEligible =
    req.user!.role === 'owner' ||
    ((sub?.plan === 'pro' || sub?.plan === 'business') &&
      (sub?.status === 'active' || sub?.status === 'trialing'));

  if (disableWatermark && !isEligible) {
    res.status(403).json({
      code: 'PRO_REQUIRED',
      error: 'Upgrade to Pro to remove the BuildPromptAI watermark from supported published websites.',
    });
    return;
  }

  db.prepare('UPDATE user_profiles SET disable_watermark = ?, updated_at = ? WHERE user_id = ?').run(
    disableWatermark ? 1 : 0,
    new Date().toISOString(),
    req.user!.id
  );

  res.json({ ok: true, disableWatermark });
});

accountRouter.get('/sessions', requireAuth, (req: AuthedRequest, res: Response) => {
  const sessions = db
    .prepare(
      `SELECT token_hash, user_agent, ip_address, created_at, expires_at
       FROM sessions WHERE user_id = ? ORDER BY datetime(created_at) DESC`
    )
    .all(req.user!.id) as Array<{
    token_hash: string;
    user_agent: string;
    ip_address: string;
    created_at: string;
    expires_at: string;
  }>;

  res.json({
    sessions: sessions.map((s) => ({
      ...s,
      isCurrent: s.token_hash === req.user!.session_token_hash,
    })),
  });
});

accountRouter.delete('/sessions/:tokenHash', requireAuth, (req: AuthedRequest, res: Response) => {
  const target = String(req.params.tokenHash);
  if (target === 'others') {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
      req.user!.id,
      req.user!.session_token_hash
    );
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash = ?').run(req.user!.id, target);
  }
  res.json({ ok: true });
});

accountRouter.delete('/', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.user!.role === 'owner') {
    const ownerCount = (
      db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'owner'`).get() as { cnt: number }
    ).cnt;
    if (ownerCount <= 1) {
      res.status(400).json({ error: 'Cannot delete the sole platform owner account.' });
      return;
    }
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

// Notifications
accountRouter.get('/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY datetime(created_at) DESC LIMIT 60')
    .all(req.user!.id);
  res.json({ notifications: rows });
});

accountRouter.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

accountRouter.post('/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    String(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

// Announcements
accountRouter.get('/announcements', requireAuth, (_req: AuthedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM announcements WHERE is_published = 1 ORDER BY datetime(created_at) DESC LIMIT 20')
    .all();
  res.json({ announcements: rows });
});

// Support Tickets
accountRouter.get('/support/tickets', requireAuth, (req: AuthedRequest, res: Response) => {
  const tickets = db
    .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY datetime(updated_at) DESC')
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const enriched = tickets.map((t) => {
    const messages = db
      .prepare(
        `SELECT m.*, u.username as sender_username
         FROM support_ticket_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.ticket_id = ?
         ORDER BY datetime(m.created_at) ASC`
      )
      .all(t.id as string);
    return { ...t, messages };
  });

  res.json({ tickets: enriched });
});

accountRouter.post('/support/tickets', requireAuth, (req: AuthedRequest, res: Response) => {
  const subject = String(req.body?.subject || '').trim();
  const category = String(req.body?.category || 'General').trim();
  const message = String(req.body?.message || '').trim();

  if (subject.length < 3 || message.length < 5) {
    res.status(400).json({ error: 'Please provide both a subject and a detailed message.' });
    return;
  }

  const ticketId = generateId('tkt');
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `INSERT INTO support_tickets (id, user_id, subject, category, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'open', ?, ?)`
    ).run(ticketId, req.user!.id, subject.slice(0, 140), category.slice(0, 40), now, now);

    db.prepare(
      `INSERT INTO support_ticket_messages (id, ticket_id, sender_id, sender_role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(generateId('tmsg'), ticketId, req.user!.id, req.user!.role, message.slice(0, 4000), now);
  })();

  notifyAllOwnersAndStaff({
    type: 'support_ticket',
    title: `New Support Ticket: ${subject}`,
    body: `${req.user!.username} opened a ${category} support ticket.`,
    linkPath: 'admin/support',
  });
  broadcastToOwners({ type: 'support:new_ticket', ticketId });

  res.status(201).json({ ok: true, ticketId });
});

accountRouter.post('/support/tickets/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const ticketId = String(req.params.id);
  const ticket = db
    .prepare('SELECT * FROM support_tickets WHERE id = ?')
    .get(ticketId) as { id: string; user_id: string } | undefined;

  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }
  if (ticket.user_id !== req.user!.id && req.user!.role === 'customer') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const content = String(req.body?.content || '').trim();
  if (!content) {
    res.status(400).json({ error: 'Reply cannot be empty.' });
    return;
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO support_ticket_messages (id, ticket_id, sender_id, sender_role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(generateId('tmsg'), ticketId, req.user!.id, req.user!.role, content.slice(0, 4000), now);
    db.prepare(`UPDATE support_tickets SET status = 'open', updated_at = ? WHERE id = ?`).run(now, ticketId);
  })();

  notifyAllOwnersAndStaff({
    type: 'support_reply',
    title: 'Customer Support Reply',
    body: `${req.user!.username} replied to support ticket.`,
    linkPath: 'admin/support',
  });

  res.status(201).json({ ok: true });
});
