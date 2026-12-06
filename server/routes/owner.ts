import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import JSZip from 'jszip';
import { db, getAllSettings, setSetting } from '../db.ts';
import { createUserNotification } from '../notifications.ts';
import { broadcastToProject, broadcastToUser } from '../realtime.ts';
import {
  generateId,
  requireAuth,
  requireOwnerOnly,
  requireOwnerOrStaff,
  validateSafeHttpUrl,
  writeAuditLog,
  type AuthedRequest,
} from '../security.ts';

export const ownerRouter = Router();

ownerRouter.use(requireAuth, requireOwnerOrStaff);

const VALID_PROJECT_STATUSES = new Set([
  'New Request',
  'Reviewing',
  'In Progress',
  'Waiting for Customer',
  'Testing',
  'Ready to Publish',
  'Published',
  'Completed',
  'Cancelled',
]);

ownerRouter.get('/overview', (_req: AuthedRequest, res: Response) => {
  const totalUsers = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
  const totalProjects = (db.prepare('SELECT COUNT(*) as cnt FROM projects').get() as { cnt: number }).cnt;
  const newRequests = (
    db.prepare(`SELECT COUNT(*) as cnt FROM projects WHERE status = 'New Request'`).get() as { cnt: number }
  ).cnt;
  const activeProjects = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM projects WHERE status NOT IN ('Published', 'Completed', 'Cancelled')`
      )
      .get() as { cnt: number }
  ).cnt;
  const completedWebsites = (
    db
      .prepare(`SELECT COUNT(*) as cnt FROM projects WHERE status IN ('Published', 'Completed')`)
      .get() as { cnt: number }
  ).cnt;
  const totalCreditsIssued = (
    db
      .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_transactions WHERE amount > 0`)
      .get() as { total: number }
  ).total;

  const subCounts = db
    .prepare(`SELECT plan, COUNT(*) as cnt FROM subscriptions GROUP BY plan`)
    .all() as Array<{ plan: string; cnt: number }>;

  const openTickets = (
    db.prepare(`SELECT COUNT(*) as cnt FROM support_tickets WHERE status != 'closed'`).get() as { cnt: number }
  ).cnt;

  const recentAuditLogs = db
    .prepare('SELECT * FROM audit_logs ORDER BY datetime(created_at) DESC LIMIT 25')
    .all();

  res.json({
    metrics: {
      totalUsers,
      totalProjects,
      newRequests,
      activeProjects,
      completedWebsites,
      totalCreditsIssued,
      openTickets,
      subscriptions: {
        free: subCounts.find((s) => s.plan === 'free')?.cnt || 0,
        pro: subCounts.find((s) => s.plan === 'pro')?.cnt || 0,
        business: subCounts.find((s) => s.plan === 'business')?.cnt || 0,
      },
    },
    recentAuditLogs,
  });
});

ownerRouter.get('/projects', (req: AuthedRequest, res: Response) => {
  const statusFilter = String(req.query.status || '').trim();
  const search = String(req.query.search || '').trim().toLowerCase();

  const rows = db
    .prepare(
      `SELECT p.*, u.username as customer_username, u.email as customer_email,
              prof.display_name as customer_display_name, s.plan as customer_plan
       FROM projects p
       JOIN users u ON u.id = p.customer_id
       LEFT JOIN user_profiles prof ON prof.user_id = u.id
       LEFT JOIN subscriptions s ON s.user_id = u.id
       ORDER BY datetime(p.updated_at) DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const filtered = rows
    .filter((r) => {
      if (statusFilter && statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (search) {
        const hay = `${r.name} ${r.project_code} ${r.customer_username} ${r.customer_email}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .map((r) => {
      const checklist = db
        .prepare('SELECT status FROM project_checklists WHERE project_id = ?')
        .all(r.id as string) as Array<{ status: string }>;
      const completed = checklist.filter((c) => c.status === 'completed').length;
      const total = checklist.length || 1;
      const unreadOwner = (
        db
          .prepare('SELECT COUNT(*) as cnt FROM project_messages WHERE project_id = ? AND read_by_owner = 0')
          .get(r.id as string) as { cnt: number }
      ).cnt;
      return {
        ...r,
        progress_percent: Math.round((completed / total) * 100),
        completed_steps: completed,
        total_steps: checklist.length,
        unread_by_owner: unreadOwner,
      };
    });

  res.json({ projects: filtered });
});

ownerRouter.patch('/projects/:id', (req: AuthedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const nextStatus =
    typeof req.body?.status === 'string' && VALID_PROJECT_STATUSES.has(req.body.status)
      ? req.body.status
      : String(existing.status);

  const nextActive =
    typeof req.body?.isActivelyWorking === 'boolean'
      ? req.body.isActivelyWorking
        ? 1
        : 0
      : Number(existing.is_actively_working);

  const nextMsg =
    typeof req.body?.latestProgressMessage === 'string'
      ? req.body.latestProgressMessage.trim().slice(0, 500)
      : String(existing.latest_progress_message || '');

  let nextPreviewUrl = String(existing.preview_url || '');
  if (typeof req.body?.previewUrl === 'string') {
    const trimmed = req.body.previewUrl.trim();
    if (!trimmed) {
      nextPreviewUrl = '';
    } else {
      const check = validateSafeHttpUrl(trimmed);
      if (!check.valid) {
        res.status(400).json({ error: `Preview URL invalid: ${check.error}` });
        return;
      }
      nextPreviewUrl = check.normalized!;
    }
  }

  const nextZipUrl =
    typeof req.body?.zipUrl === 'string' ? req.body.zipUrl.trim().slice(0, 500) : String(existing.zip_url || '');
  const nextApkUrl =
    typeof req.body?.apkUrl === 'string' ? req.body.apkUrl.trim().slice(0, 500) : String(existing.apk_url || '');

  const nextAssignedStaff =
    req.body?.assignedStaffId !== undefined ? req.body.assignedStaffId || null : existing.assigned_staff_id;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE projects
     SET status = ?, is_actively_working = ?, latest_progress_message = ?,
         preview_url = ?, zip_url = ?, apk_url = ?, assigned_staff_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextStatus,
    nextActive,
    nextMsg,
    nextPreviewUrl,
    nextZipUrl,
    nextApkUrl,
    nextAssignedStaff,
    now,
    projectId
  );

  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown>;
  broadcastToProject(projectId, existing.customer_id as string, {
    type: 'project:updated',
    project: updated,
  });

  if (existing.is_actively_working === 0 && nextActive === 1) {
    createUserNotification({
      userId: existing.customer_id as string,
      type: 'build_started',
      category: 'progress',
      title: `Work Started on ${existing.name}`,
      body: nextMsg || 'BuildPromptAI is now actively building your website.',
      linkPath: `project/${projectId}`,
    });
  } else if (existing.status !== nextStatus) {
    const isCancel = nextStatus === 'Cancelled';
    const isWaiting = nextStatus === 'Waiting for Customer';
    createUserNotification({
      userId: existing.customer_id as string,
      type: isCancel ? 'project_cancelled' : isWaiting ? 'needs_info' : 'status_updated',
      category: 'progress',
      title: isWaiting
        ? `Information Needed: ${existing.name}`
        : `Project Status: ${nextStatus}`,
      body: nextMsg || `Your project ${existing.name} is now ${nextStatus}.`,
      linkPath: `project/${projectId}`,
    });
  }

  writeAuditLog(
    req.user!.id,
    req.user!.email,
    'project_updated',
    'project',
    projectId,
    `status=${nextStatus}, active=${nextActive}`,
    req.ip || ''
  );

  res.json({ project: updated });
});

ownerRouter.patch('/projects/:id/checklist/:itemId', (req: AuthedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const itemId = String(req.params.itemId);
  const status = String(req.body?.status || '');
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : null;

  if (status && !['pending', 'in_progress', 'completed'].includes(status)) {
    res.status(400).json({ error: 'Invalid checklist status.' });
    return;
  }

  const project = db.prepare('SELECT id, customer_id, name FROM projects WHERE id = ?').get(projectId) as
    | { id: string; customer_id: string; name: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const item = db
    .prepare('SELECT * FROM project_checklists WHERE id = ? AND project_id = ?')
    .get(itemId, projectId) as { id: string; title: string; status: string } | undefined;
  if (!item) {
    res.status(404).json({ error: 'Checklist item not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE project_checklists SET status = ?, title = ?, updated_at = ? WHERE id = ?'
  ).run(status || item.status, title || item.title, now, itemId);

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);

  const checklist = db
    .prepare('SELECT * FROM project_checklists WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId) as Array<{ id: string; status: string; title: string }>;

  broadcastToProject(projectId, project.customer_id, {
    type: 'checklist:updated',
    projectId,
    checklist,
  });

  if (status && status !== item.status) {
    createUserNotification({
      userId: project.customer_id,
      type: 'checklist_progress',
      category: 'progress',
      title: `Build Progress: ${project.name}`,
      body: `${title || item.title} is now ${status.replace('_', ' ')}.`,
      linkPath: `project/${projectId}`,
    });
  }

  res.json({ checklist });
});

ownerRouter.post('/projects/:id/checklist', (req: AuthedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const title = String(req.body?.title || '').trim().slice(0, 140);
  if (!title) {
    res.status(400).json({ error: 'Checklist step title is required.' });
    return;
  }

  const project = db.prepare('SELECT id, customer_id FROM projects WHERE id = ?').get(projectId) as
    | { id: string; customer_id: string }
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const maxSort = (
    db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM project_checklists WHERE project_id = ?')
      .get(projectId) as { m: number }
  ).m;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_checklists (id, project_id, sort_order, title, status, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?)`
  ).run(generateId('chk'), projectId, maxSort + 1, title, now);

  const checklist = db
    .prepare('SELECT * FROM project_checklists WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId);

  broadcastToProject(projectId, project.customer_id, {
    type: 'checklist:updated',
    projectId,
    checklist,
  });

  res.status(201).json({ checklist });
});

ownerRouter.post('/projects/:id/publish', (req: AuthedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
    | Record<string, unknown>
    | undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const websiteName = String(req.body?.websiteName || project.name).trim().slice(0, 120);
  const finalUrlRaw = String(req.body?.finalUrl || '').trim();
  const previewUrlRaw = String(req.body?.previewUrl || '').trim();
  const zipUrlRaw = String(req.body?.zipUrl || '').trim();
  const apkUrlRaw = String(req.body?.apkUrl || '').trim();
  const deliveryNotes = String(req.body?.deliveryNotes || '').trim().slice(0, 4000);

  const finalCheck = validateSafeHttpUrl(finalUrlRaw);
  if (!finalCheck.valid) {
    res.status(400).json({ error: `Final website URL is invalid: ${finalCheck.error}` });
    return;
  }

  let previewUrl = '';
  if (previewUrlRaw) {
    const c = validateSafeHttpUrl(previewUrlRaw);
    if (!c.valid) {
      res.status(400).json({ error: `Preview URL is invalid: ${c.error}` });
      return;
    }
    previewUrl = c.normalized!;
  } else {
    previewUrl = finalCheck.normalized!;
  }

  const validateOptionalUrlOrInternal = (raw: string, label: string): { ok: boolean; value: string; err?: string } => {
    if (!raw) return { ok: true, value: '' };
    if (raw.startsWith('/api/projects/files/')) return { ok: true, value: raw };
    const c = validateSafeHttpUrl(raw);
    if (!c.valid) return { ok: false, value: '', err: `${label} invalid: ${c.error}` };
    return { ok: true, value: c.normalized! };
  };

  const zipCheck = validateOptionalUrlOrInternal(zipUrlRaw, 'ZIP URL');
  if (!zipCheck.ok) {
    res.status(400).json({ error: zipCheck.err });
    return;
  }
  const apkCheck = validateOptionalUrlOrInternal(apkUrlRaw, 'APK URL');
  if (!apkCheck.ok) {
    res.status(400).json({ error: apkCheck.err });
    return;
  }

  // Server-side watermark enforcement based on verified active Pro/Business subscription
  const customerId = String(project.customer_id);
  const customerUser = db.prepare('SELECT role FROM users WHERE id = ?').get(customerId) as { role: string };
  const sub = db
    .prepare('SELECT plan, status FROM subscriptions WHERE user_id = ?')
    .get(customerId) as { plan: string; status: string } | undefined;
  const profile = db
    .prepare('SELECT disable_watermark FROM user_profiles WHERE user_id = ?')
    .get(customerId) as { disable_watermark: number } | undefined;

  const isEligibleToRemoveWatermark =
    customerUser?.role === 'owner' ||
    ((sub?.plan === 'pro' || sub?.plan === 'business') &&
      (sub?.status === 'active' || sub?.status === 'trialing'));
  const watermarkApplied = isEligibleToRemoveWatermark && profile?.disable_watermark === 1 ? 0 : 1;

  const now = new Date().toISOString();
  const deliveryId = generateId('del');
  const chatMsgId = generateId('msg');

  db.transaction(() => {
    db.prepare(
      `UPDATE projects
       SET name = ?, status = 'Published', is_actively_working = 0,
           published_url = ?, preview_url = ?, zip_url = ?, apk_url = ?,
           delivery_notes = ?, watermark_enabled = ?,
           latest_progress_message = 'Your website has been published and is live!',
           published_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      websiteName,
      finalCheck.normalized!,
      previewUrl,
      zipCheck.value,
      apkCheck.value,
      deliveryNotes,
      watermarkApplied,
      now,
      now,
      projectId
    );

    db.prepare(
      `UPDATE project_checklists SET status = 'completed', updated_at = ? WHERE project_id = ?`
    ).run(now, projectId);

    db.prepare(
      `INSERT INTO project_deliveries (
         id, project_id, published_by, website_name, final_url, preview_url,
         zip_url, apk_url, delivery_notes, watermark_applied, published_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      deliveryId,
      projectId,
      req.user!.id,
      websiteName,
      finalCheck.normalized!,
      previewUrl,
      zipCheck.value,
      apkCheck.value,
      deliveryNotes,
      watermarkApplied,
      now
    );

    const deliverySummary = [
      `Your website "${websiteName}" is published and ready!`,
      `Live URL: ${finalCheck.normalized!}`,
      zipCheck.value ? `ZIP Download: ${zipCheck.value}` : '',
      apkCheck.value ? `APK Download: ${apkCheck.value}` : '',
      deliveryNotes ? `\nDelivery Notes:\n${deliveryNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    db.prepare(
      `INSERT INTO project_messages (
         id, project_id, sender_id, sender_role, content, read_by_customer, read_by_owner, created_at
       ) VALUES (?, ?, ?, ?, ?, 0, 1, ?)`
    ).run(chatMsgId, projectId, req.user!.id, req.user!.role, deliverySummary, now);
  })();

  const updatedProject = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown>;
  const checklist = db
    .prepare('SELECT * FROM project_checklists WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectId);
  const chatMessage = db
    .prepare(
      `SELECT m.*, u.username as sender_username, p.display_name as sender_display_name
       FROM project_messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE m.id = ?`
    )
    .get(chatMsgId);

  broadcastToProject(projectId, customerId, {
    type: 'project:published',
    project: updatedProject,
    checklist,
    message: chatMessage,
  });

  createUserNotification({
    userId: customerId,
    type: 'website_published',
    category: 'published',
    title: 'Your Website is Ready!',
    body: `${websiteName} has been published at ${finalCheck.normalized!}`,
    linkPath: `project/${projectId}`,
  });

  writeAuditLog(
    req.user!.id,
    req.user!.email,
    'project_published',
    'project',
    projectId,
    finalCheck.normalized!,
    req.ip || ''
  );

  res.json({ ok: true, project: updatedProject });
});

ownerRouter.post('/projects/:id/refund', (req: AuthedRequest, res: Response) => {
  const projectId = String(req.params.id);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
    | { id: string; customer_id: string; name: string; project_code: string; credit_cost: number; credit_status: string }
    | undefined;

  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  if (project.credit_status === 'refunded') {
    res.status(400).json({ error: 'Credits for this project have already been refunded.' });
    return;
  }
  if (project.credit_cost <= 0 || project.credit_status !== 'paid') {
    res.status(400).json({ error: 'This project does not have paid credits eligible for refund.' });
    return;
  }

  const now = new Date().toISOString();
  const reason = String(req.body?.reason || 'Owner issued refund').trim().slice(0, 200);

  db.transaction(() => {
    const wallet = db
      .prepare('SELECT balance FROM credit_wallets WHERE user_id = ?')
      .get(project.customer_id) as { balance: number };
    const nextBalance = (wallet?.balance || 0) + project.credit_cost;

    db.prepare('UPDATE credit_wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(
      nextBalance,
      now,
      project.customer_id
    );
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
       VALUES (?, ?, ?, 'refunded', ?, ?, ?, ?)`
    ).run(
      generateId('ctx'),
      project.customer_id,
      projectId,
      project.credit_cost,
      nextBalance,
      `Refund for ${project.name} (${project.project_code}): ${reason}`,
      now
    );
    db.prepare(`UPDATE projects SET credit_status = 'refunded', updated_at = ? WHERE id = ?`).run(
      now,
      projectId
    );
  })();

  broadcastToUser(project.customer_id, { type: 'billing:updated' });
  createUserNotification({
    userId: project.customer_id,
    type: 'credits_refunded',
    category: 'billing',
    title: 'Credits Refunded',
    body: `${project.credit_cost} credits were refunded for project ${project.name}.`,
    linkPath: 'credits',
  });

  writeAuditLog(
    req.user!.id,
    req.user!.email,
    'credits_refunded',
    'project',
    projectId,
    `+${project.credit_cost} credits`,
    req.ip || ''
  );

  res.json({ ok: true });
});

// Customers Management
ownerRouter.get('/customers', (_req: AuthedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.username, u.role, u.email_verified, u.created_at,
              p.display_name, p.avatar_url, p.company,
              w.balance as credit_balance, w.is_infinite as credit_is_infinite,
              s.plan as subscription_plan, s.status as subscription_status,
              (SELECT COUNT(*) FROM projects pr WHERE pr.customer_id = u.id) as project_count
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN credit_wallets w ON w.user_id = u.id
       LEFT JOIN subscriptions s ON s.user_id = u.id
       ORDER BY datetime(u.created_at) DESC`
    )
    .all();
  res.json({ customers: rows });
});

ownerRouter.get('/customers/:id', (req: AuthedRequest, res: Response) => {
  const userId = String(req.params.id);
  const customer = db
    .prepare(
      `SELECT u.id, u.email, u.username, u.role, u.email_verified, u.created_at,
              p.display_name, p.avatar_url, p.bio, p.company,
              w.balance as credit_balance, w.is_infinite as credit_is_infinite,
              s.plan as subscription_plan, s.status as subscription_status
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN credit_wallets w ON w.user_id = u.id
       LEFT JOIN subscriptions s ON s.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }

  const projects = db
    .prepare('SELECT * FROM projects WHERE customer_id = ? ORDER BY datetime(created_at) DESC')
    .all(userId);
  const transactions = db
    .prepare('SELECT * FROM credit_transactions WHERE user_id = ? ORDER BY datetime(created_at) DESC LIMIT 50')
    .all(userId);

  res.json({ customer, projects, transactions });
});

ownerRouter.post('/customers/:id/credits', (req: AuthedRequest, res: Response) => {
  const userId = String(req.params.id);
  const amount = Number(req.body?.amount || 0);
  const setInfinite = req.body?.isInfinite;
  const description = String(req.body?.description || 'Owner manual credit adjustment').trim().slice(0, 200);

  const wallet = db
    .prepare('SELECT balance, is_infinite FROM credit_wallets WHERE user_id = ?')
    .get(userId) as { balance: number; is_infinite: number } | undefined;
  if (!wallet) {
    res.status(404).json({ error: 'User wallet not found.' });
    return;
  }

  const now = new Date().toISOString();
  const nextBalance = Math.max(0, wallet.balance + Math.trunc(amount));
  const nextInfinite =
    typeof setInfinite === 'boolean' && req.user!.role === 'owner'
      ? setInfinite
        ? 1
        : 0
      : wallet.is_infinite;

  db.transaction(() => {
    db.prepare('UPDATE credit_wallets SET balance = ?, is_infinite = ?, updated_at = ? WHERE user_id = ?').run(
      nextBalance,
      nextInfinite,
      now,
      userId
    );
    if (amount !== 0) {
      db.prepare(
        `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
         VALUES (?, ?, NULL, 'admin_adjustment', ?, ?, ?, ?)`
      ).run(generateId('ctx'), userId, Math.trunc(amount), nextBalance, description, now);
    }
  })();

  broadcastToUser(userId, { type: 'billing:updated' });
  createUserNotification({
    userId,
    type: 'credits_adjusted',
    category: 'billing',
    title: 'Credit Balance Updated',
    body:
      typeof setInfinite === 'boolean'
        ? setInfinite
          ? 'Your account now has unlimited credits.'
          : `Credits adjusted: ${description}`
        : `${amount >= 0 ? '+' : ''}${Math.trunc(amount)} credits (${description})`,
    linkPath: 'credits',
  });

  writeAuditLog(
    req.user!.id,
    req.user!.email,
    'credits_adjusted',
    'user',
    userId,
    `amount=${amount}, infinite=${nextInfinite}`,
    req.ip || ''
  );

  res.json({ ok: true, balance: nextBalance, isInfinite: nextInfinite === 1 });
});

// Subscriptions & Global Credit Ledger
ownerRouter.get('/subscriptions', (_req: AuthedRequest, res: Response) => {
  const subscriptions = db
    .prepare(
      `SELECT s.*, u.email, u.username, p.display_name
       FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       ORDER BY datetime(s.updated_at) DESC`
    )
    .all();
  const payments = db
    .prepare(
      `SELECT pay.*, u.email, u.username
       FROM payments pay
       JOIN users u ON u.id = pay.user_id
       ORDER BY datetime(pay.created_at) DESC LIMIT 100`
    )
    .all();
  res.json({ subscriptions, payments });
});

ownerRouter.get('/credits', (_req: AuthedRequest, res: Response) => {
  const transactions = db
    .prepare(
      `SELECT t.*, u.email, u.username
       FROM credit_transactions t
       JOIN users u ON u.id = t.user_id
       ORDER BY datetime(t.created_at) DESC LIMIT 150`
    )
    .all();
  res.json({ transactions, settings: getAllSettings() });
});

// Announcements
ownerRouter.get('/announcements', (_req: AuthedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM announcements ORDER BY datetime(created_at) DESC').all();
  res.json({ announcements: rows });
});

ownerRouter.post('/announcements', (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || '').trim().slice(0, 140);
  const content = String(req.body?.content || '').trim().slice(0, 3000);
  const severity = ['info', 'feature', 'maintenance'].includes(req.body?.severity)
    ? String(req.body.severity)
    : 'info';
  const isPublished = req.body?.isPublished !== false ? 1 : 0;

  if (!title || !content) {
    res.status(400).json({ error: 'Announcement title and content are required.' });
    return;
  }

  const id = generateId('ann');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO announcements (id, title, content, severity, is_published, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, title, content, severity, isPublished, req.user!.id, now, now);

  writeAuditLog(req.user!.id, req.user!.email, 'announcement_created', 'announcement', id, title, req.ip || '');
  res.status(201).json({ announcement: db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) });
});

ownerRouter.patch('/announcements/:id', (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Announcement not found.' });
    return;
  }

  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : String(existing.title);
  const content =
    typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 3000) : String(existing.content);
  const severity = ['info', 'feature', 'maintenance'].includes(req.body?.severity)
    ? String(req.body.severity)
    : String(existing.severity);
  const isPublished =
    typeof req.body?.isPublished === 'boolean'
      ? req.body.isPublished
        ? 1
        : 0
      : Number(existing.is_published);

  db.prepare(
    'UPDATE announcements SET title = ?, content = ?, severity = ?, is_published = ?, updated_at = ? WHERE id = ?'
  ).run(title, content, severity, isPublished, new Date().toISOString(), id);

  res.json({ announcement: db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) });
});

ownerRouter.delete('/announcements/:id', (req: AuthedRequest, res: Response) => {
  db.prepare('DELETE FROM announcements WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// Support Tickets
ownerRouter.get('/support/tickets', (_req: AuthedRequest, res: Response) => {
  const tickets = db
    .prepare(
      `SELECT t.*, u.email as customer_email, u.username as customer_username
       FROM support_tickets t
       JOIN users u ON u.id = t.user_id
       ORDER BY datetime(t.updated_at) DESC`
    )
    .all() as Array<Record<string, unknown>>;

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

ownerRouter.post('/support/tickets/:id/reply', (req: AuthedRequest, res: Response) => {
  const ticketId = String(req.params.id);
  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId) as
    | { id: string; user_id: string; subject: string }
    | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found.' });
    return;
  }

  const content = String(req.body?.content || '').trim();
  if (!content) {
    res.status(400).json({ error: 'Reply message cannot be empty.' });
    return;
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO support_ticket_messages (id, ticket_id, sender_id, sender_role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(generateId('tmsg'), ticketId, req.user!.id, req.user!.role, content.slice(0, 4000), now);
    db.prepare(`UPDATE support_tickets SET status = 'answered', updated_at = ? WHERE id = ?`).run(now, ticketId);
  })();

  createUserNotification({
    userId: ticket.user_id,
    type: 'support_reply',
    category: 'messages',
    title: `Support Reply: ${ticket.subject}`,
    body: content.slice(0, 140),
    linkPath: 'support',
  });

  res.json({ ok: true });
});

ownerRouter.patch('/support/tickets/:id/status', (req: AuthedRequest, res: Response) => {
  const status = String(req.body?.status || '');
  if (!['open', 'answered', 'closed'].includes(status)) {
    res.status(400).json({ error: 'Invalid ticket status.' });
    return;
  }
  db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(
    status,
    new Date().toISOString(),
    String(req.params.id)
  );
  res.json({ ok: true });
});

// Owner Settings (Owner Only)
ownerRouter.get('/settings', requireOwnerOnly, (_req: AuthedRequest, res: Response) => {
  res.json({ settings: getAllSettings() });
});

ownerRouter.patch('/settings', requireOwnerOnly, (req: AuthedRequest, res: Response) => {
  const updates = req.body?.settings as Record<string, string> | undefined;
  if (!updates || typeof updates !== 'object') {
    res.status(400).json({ error: 'Settings payload is required.' });
    return;
  }

  const allowedKeys = new Set([
    'app_name',
    'tagline',
    'support_email',
    'watermark_text',
    'watermark_enabled_globally',
    'starter_credits',
    'credit_cost_small',
    'credit_cost_medium',
    'credit_cost_large',
    'credit_cost_custom',
    'plan_free_price',
    'plan_free_credits',
    'plan_free_max_active',
    'plan_pro_price',
    'plan_pro_credits',
    'plan_pro_max_active',
    'plan_business_price',
    'plan_business_credits',
    'plan_business_max_active',
    'credit_pack_small_credits',
    'credit_pack_small_price',
    'credit_pack_medium_credits',
    'credit_pack_medium_price',
    'credit_pack_large_credits',
    'credit_pack_large_price',
    'authorized_owner_emails',
    'authorized_staff_emails',
  ]);

  for (const [k, v] of Object.entries(updates)) {
    if (!allowedKeys.has(k)) continue;
    setSetting(k, String(v));
  }

  // Sync newly authorized owner/staff emails if any existing user accounts match
  const now = new Date().toISOString();
  try {
    const ownerEmails = JSON.parse(updates.authorized_owner_emails || '[]') as string[];
    for (const email of ownerEmails) {
      const clean = email.trim().toLowerCase();
      if (!clean) continue;
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(clean) as { id: string } | undefined;
      if (existing) {
        db.prepare(`UPDATE users SET role = 'owner', updated_at = ? WHERE id = ?`).run(now, existing.id);
        db.prepare(`UPDATE credit_wallets SET is_infinite = 1, updated_at = ? WHERE user_id = ?`).run(
          now,
          existing.id
        );
      }
    }
  } catch {
    // ignore malformed list
  }

  try {
    const staffEmails = JSON.parse(updates.authorized_staff_emails || '[]') as string[];
    for (const email of staffEmails) {
      const clean = email.trim().toLowerCase();
      if (!clean) continue;
      const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(clean) as
        | { id: string; role: string }
        | undefined;
      if (existing && existing.role === 'customer') {
        db.prepare(`UPDATE users SET role = 'staff', updated_at = ? WHERE id = ?`).run(now, existing.id);
        db.prepare(`UPDATE credit_wallets SET is_infinite = 1, updated_at = ? WHERE user_id = ?`).run(
          now,
          existing.id
        );
      }
    }
  } catch {
    // ignore malformed list
  }

  writeAuditLog(
    req.user!.id,
    req.user!.email,
    'owner_settings_updated',
    'settings',
    'global',
    Object.keys(updates).join(','),
    req.ip || ''
  );

  res.json({ ok: true, settings: getAllSettings() });
});

// Downloadable Platform Source ZIP (Owner Only)
ownerRouter.get('/export-source-zip', requireOwnerOnly, async (_req: AuthedRequest, res: Response) => {
  const zip = new JSZip();
  const root = process.cwd();
  const includeDirs = ['src', 'server', 'public'];
  const includeFiles = [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'metadata.json',
    'server.ts',
    '.env.example',
    '.gitignore',
    'README.md',
    'TESTING_REPORT.md',
  ];

  const addFileIfExists = (relPath: string) => {
    const full = path.join(root, relPath);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      zip.file(relPath, fs.readFileSync(full));
    }
  };

  const addDirRecursive = (relDir: string) => {
    const fullDir = path.join(root, relDir);
    if (!fs.existsSync(fullDir)) return;
    for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
      const relEntry = path.join(relDir, entry.name);
      if (entry.isDirectory()) {
        addDirRecursive(relEntry);
      } else if (entry.isFile()) {
        addFileIfExists(relEntry);
      }
    }
  };

  includeFiles.forEach(addFileIfExists);
  includeDirs.forEach(addDirRecursive);

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="buildpromptai-platform-source.zip"');
  res.send(buffer);
});
