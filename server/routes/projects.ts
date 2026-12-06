import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import multer from 'multer';
import {
  db,
  DEFAULT_CHECKLIST_STEPS,
  DELIVERABLES_DIR,
  getSetting,
  PROJECT_FILES_DIR,
  UPLOADS_DIR,
} from '../db.ts';
import { createUserNotification, notifyAllOwnersAndStaff } from '../notifications.ts';
import { broadcastToOwners, broadcastToProject } from '../realtime.ts';
import {
  createRateLimiter,
  generateId,
  generateProjectCode,
  requireAuth,
  resolveSafeFilePath,
  writeAuditLog,
  type AuthedRequest,
} from '../security.ts';

export const projectsRouter = Router();

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.pdf',
  '.txt',
  '.md',
  '.zip',
  '.json',
  '.csv',
  '.apk',
]);

const uploadLimiter = createRateLimiter(10 * 60 * 1000, 30, 'upload');
const submitLimiter = createRateLimiter(15 * 60 * 1000, 20, 'submit_project');

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const category = String((req as AuthedRequest).body?.category || 'attachment');
    if (category === 'deliverable') {
      cb(null, DELIVERABLES_DIR);
    } else {
      cb(null, PROJECT_FILES_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${generateId('file')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`File type ${ext || 'unknown'} is not permitted.`));
      return;
    }
    cb(null, true);
  },
});

function computeProjectSummary(projectRow: Record<string, unknown>) {
  const checklist = db
    .prepare('SELECT id, sort_order, title, status, updated_at FROM project_checklists WHERE project_id = ? ORDER BY sort_order ASC')
    .all(projectRow.id as string) as Array<{
    id: string;
    sort_order: number;
    title: string;
    status: string;
    updated_at: string;
  }>;

  const total = checklist.length || 1;
  const completed = checklist.filter((c) => c.status === 'completed').length;
  const progressPercent = Math.round((completed / total) * 100);

  const unreadCustomer = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM project_messages WHERE project_id = ? AND read_by_customer = 0')
      .get(projectRow.id as string) as { cnt: number }
  ).cnt;

  const unreadOwner = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM project_messages WHERE project_id = ? AND read_by_owner = 0')
      .get(projectRow.id as string) as { cnt: number }
  ).cnt;

  return {
    ...projectRow,
    progress_percent: progressPercent,
    completed_steps: completed,
    total_steps: checklist.length,
    unread_by_customer: unreadCustomer,
    unread_by_owner: unreadOwner,
  };
}

function getAuthorizedProject(projectId: string, userId: string, role: string) {
  const project = db
    .prepare(
      `SELECT p.*, u.username as customer_username, u.email as customer_email,
              prof.display_name as customer_display_name, prof.avatar_url as customer_avatar,
              prof.disable_watermark as customer_disable_watermark,
              s.plan as customer_plan, s.status as customer_sub_status
       FROM projects p
       JOIN users u ON u.id = p.customer_id
       LEFT JOIN user_profiles prof ON prof.user_id = u.id
       LEFT JOIN subscriptions s ON s.user_id = u.id
       WHERE p.id = ? OR p.project_code = ?`
    )
    .get(projectId, projectId) as Record<string, unknown> | undefined;

  if (!project) return { error: 404 as const, project: null };
  if (role !== 'owner' && role !== 'staff' && project.customer_id !== userId) {
    return { error: 403 as const, project: null };
  }
  return { error: null, project };
}

projectsRouter.get('/', requireAuth, (req: AuthedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT * FROM projects WHERE customer_id = ? ORDER BY datetime(created_at) DESC`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    projects: rows.map(computeProjectSummary),
  });
});

projectsRouter.post('/', requireAuth, submitLimiter, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const name = String(req.body?.name || '').trim();
  const prompt = String(req.body?.prompt || '').trim();
  const tierKey = String(req.body?.tierKey || 'medium') as 'small' | 'medium' | 'large' | 'custom';
  const colorsBranding = String(req.body?.colorsBranding || '').trim().slice(0, 400);
  const requestedPages = String(req.body?.requestedPages || '').trim().slice(0, 600);
  const mobileFriendly = req.body?.mobileFriendly !== false ? 1 : 0;

  if (name.length < 2 || name.length > 120) {
    res.status(400).json({ error: 'Project name must be between 2 and 120 characters.' });
    return;
  }
  if (prompt.length < 15 || prompt.length > 15000) {
    res.status(400).json({ error: 'Please provide a detailed website prompt (15 to 15,000 characters).' });
    return;
  }
  if (!['small', 'medium', 'large', 'custom'].includes(tierKey)) {
    res.status(400).json({ error: 'Invalid project tier.' });
    return;
  }

  const sub = db
    .prepare('SELECT plan, status FROM subscriptions WHERE user_id = ?')
    .get(user.id) as { plan: string; status: string } | undefined;

  const activeCount = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM projects
         WHERE customer_id = ? AND status NOT IN ('Published', 'Completed', 'Cancelled')`
      )
      .get(user.id) as { cnt: number }
  ).cnt;

  const plan = sub?.status === 'active' || sub?.status === 'trialing' ? sub.plan : 'free';
  const maxActive =
    plan === 'business'
      ? Number(getSetting('plan_business_max_active', '15'))
      : plan === 'pro'
        ? Number(getSetting('plan_pro_max_active', '5'))
        : Number(getSetting('plan_free_max_active', '2'));

  if (user.role === 'customer' && activeCount >= maxActive) {
    res.status(403).json({
      error: `Your ${plan.toUpperCase()} plan allows up to ${maxActive} active projects at a time. Upgrade or wait for a build to finish.`,
    });
    return;
  }

  const creditCostMap: Record<string, number> = {
    small: Number(getSetting('credit_cost_small', '10')),
    medium: Number(getSetting('credit_cost_medium', '25')),
    large: Number(getSetting('credit_cost_large', '50')),
    custom: Number(getSetting('credit_cost_custom', '0')),
  };
  const cost = Math.max(0, creditCostMap[tierKey] ?? 25);

  const profile = db
    .prepare('SELECT disable_watermark FROM user_profiles WHERE user_id = ?')
    .get(user.id) as { disable_watermark: number } | undefined;

  const eligibleToRemoveWatermark =
    user.role === 'owner' ||
    ((plan === 'pro' || plan === 'business') && (sub?.status === 'active' || sub?.status === 'trialing'));
  const watermarkEnabled = eligibleToRemoveWatermark && profile?.disable_watermark === 1 ? 0 : 1;

  const projectId = generateId('prj');
  const projectCode = generateProjectCode();
  const now = new Date().toISOString();

  try {
    const tx = db.transaction(() => {
      const wallet = db
        .prepare('SELECT balance, is_infinite FROM credit_wallets WHERE user_id = ?')
        .get(user.id) as { balance: number; is_infinite: number } | undefined;

      if (!wallet) {
        throw new Error('WALLET_MISSING');
      }

      if (wallet.is_infinite !== 1 && cost > 0 && wallet.balance < cost) {
        throw new Error('INSUFFICIENT_CREDITS');
      }

      let creditStatus: 'paid' | 'quoted' | 'waived' = 'paid';
      let deductAmount = 0;
      let nextBalance = wallet.balance;

      if (tierKey === 'custom' && cost === 0) {
        creditStatus = 'quoted';
      } else if (wallet.is_infinite === 1) {
        creditStatus = 'waived';
      } else if (cost > 0) {
        deductAmount = cost;
        nextBalance = wallet.balance - cost;
        db.prepare('UPDATE credit_wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(
          nextBalance,
          now,
          user.id
        );
      }

      db.prepare(
        `INSERT INTO projects (
           id, project_code, customer_id, name, prompt, tier_key, credit_cost, credit_status,
           status, is_actively_working, latest_progress_message, watermark_enabled,
           colors_branding, requested_pages, mobile_friendly, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New Request', 0, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        projectId,
        projectCode,
        user.id,
        name,
        prompt,
        tierKey,
        cost,
        creditStatus,
        'Your request has been received! BuildPromptAI is preparing your project.',
        watermarkEnabled,
        colorsBranding,
        requestedPages,
        mobileFriendly,
        now,
        now
      );

      if (deductAmount > 0) {
        db.prepare(
          `INSERT INTO credit_transactions (id, user_id, project_id, type, amount, balance_after, description, created_at)
           VALUES (?, ?, ?, 'spent', ?, ?, ?, ?)`
        ).run(
          generateId('ctx'),
          user.id,
          projectId,
          -deductAmount,
          nextBalance,
          `Build request submitted: ${name} (${projectCode})`,
          now
        );
      }

      const insertChecklist = db.prepare(
        `INSERT INTO project_checklists (id, project_id, sort_order, title, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      DEFAULT_CHECKLIST_STEPS.forEach((stepTitle, idx) => {
        insertChecklist.run(
          generateId('chk'),
          projectId,
          idx + 1,
          stepTitle,
          idx === 0 ? 'completed' : 'pending',
          now
        );
      });

      db.prepare(
        `INSERT INTO project_messages (
           id, project_id, sender_id, sender_role, content, read_by_customer, read_by_owner, created_at
         ) VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
      ).run(
        generateId('msg'),
        projectId,
        user.id,
        user.role,
        `Project "${name}" (${projectCode}) submitted.\n\nOriginal Prompt:\n${prompt}`,
        now
      );
    });
    tx();
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'INSUFFICIENT_CREDITS') {
      res.status(402).json({
        error: `Insufficient credits. This ${tierKey} build requires ${cost} credits.`,
      });
      return;
    }
    res.status(500).json({ error: 'Unable to submit build request. No credits were charged.' });
    return;
  }

  createUserNotification({
    userId: user.id,
    type: 'project_received',
    category: 'progress',
    title: 'Request Received',
    body: `Your request "${name}" (${projectCode}) has been received and sent to the BuildPromptAI team.`,
    linkPath: `project/${projectId}`,
  });

  notifyAllOwnersAndStaff({
    type: 'new_request',
    title: `New Build Request: ${name}`,
    body: `${user.username} (${user.email}) submitted project ${projectCode} (${tierKey}).`,
    linkPath: `owner/project/${projectId}`,
  });

  const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown>;
  const summary = computeProjectSummary(created);
  broadcastToOwners({ type: 'project:created', project: summary });
  writeAuditLog(user.id, user.email, 'project_created', 'project', projectId, projectCode, req.ip || '');

  res.status(201).json({ project: summary });
});

projectsRouter.get('/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const { error, project } = getAuthorizedProject(String(req.params.id), req.user!.id, req.user!.role);
  if (error || !project) {
    res.status(error || 404).json({ error: error === 403 ? 'Access denied.' : 'Project not found.' });
    return;
  }

  const checklist = db
    .prepare('SELECT * FROM project_checklists WHERE project_id = ? ORDER BY sort_order ASC')
    .all(project.id as string);

  const messages = db
    .prepare(
      `SELECT m.*, u.username as sender_username, p.display_name as sender_display_name, p.avatar_url as sender_avatar
       FROM project_messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE m.project_id = ?
       ORDER BY datetime(m.created_at) ASC`
    )
    .all(project.id as string);

  const files = db
    .prepare('SELECT * FROM project_files WHERE project_id = ? ORDER BY datetime(created_at) DESC')
    .all(project.id as string);

  const deliveries = db
    .prepare('SELECT * FROM project_deliveries WHERE project_id = ? ORDER BY datetime(published_at) DESC')
    .all(project.id as string);

  const changeRequests = db
    .prepare('SELECT * FROM project_change_requests WHERE project_id = ? ORDER BY datetime(created_at) DESC')
    .all(project.id as string);

  res.json({
    project: computeProjectSummary(project),
    checklist,
    messages,
    files,
    deliveries,
    changeRequests,
  });
});

projectsRouter.post('/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const { error, project } = getAuthorizedProject(String(req.params.id), req.user!.id, req.user!.role);
  if (error || !project) {
    res.status(error || 404).json({ error: error === 403 ? 'Access denied.' : 'Project not found.' });
    return;
  }

  const content = String(req.body?.content || '').trim();
  const attachmentUrl = String(req.body?.attachmentUrl || '').trim();
  const attachmentName = String(req.body?.attachmentName || '').trim();

  if (!content && !attachmentUrl) {
    res.status(400).json({ error: 'Message content cannot be empty.' });
    return;
  }
  if (content.length > 6000) {
    res.status(400).json({ error: 'Message cannot exceed 6,000 characters.' });
    return;
  }

  const user = req.user!;
  const isOwnerSide = user.role === 'owner' || user.role === 'staff';
  const msgId = generateId('msg');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO project_messages (
       id, project_id, sender_id, sender_role, content, attachment_url, attachment_name,
       read_by_customer, read_by_owner, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msgId,
    project.id as string,
    user.id,
    user.role,
    content,
    attachmentUrl,
    attachmentName,
    isOwnerSide ? 0 : 1,
    isOwnerSide ? 1 : 0,
    now
  );

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, project.id as string);

  const message = db
    .prepare(
      `SELECT m.*, u.username as sender_username, p.display_name as sender_display_name, p.avatar_url as sender_avatar
       FROM project_messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE m.id = ?`
    )
    .get(msgId);

  broadcastToProject(project.id as string, project.customer_id as string, {
    type: 'message:new',
    projectId: project.id,
    message,
  });

  if (isOwnerSide) {
    createUserNotification({
      userId: project.customer_id as string,
      type: 'owner_message',
      category: 'messages',
      title: `New Message on ${project.name}`,
      body: content.slice(0, 140) || 'Sent an attachment.',
      linkPath: `project/${project.id}`,
    });
  } else {
    notifyAllOwnersAndStaff({
      type: 'customer_message',
      title: `Customer Reply: ${project.name}`,
      body: `${user.username}: ${content.slice(0, 140)}`,
      linkPath: `owner/project/${project.id}`,
    });
  }

  res.status(201).json({ message });
});

projectsRouter.post('/:id/messages/read', requireAuth, (req: AuthedRequest, res: Response) => {
  const { error, project } = getAuthorizedProject(String(req.params.id), req.user!.id, req.user!.role);
  if (error || !project) {
    res.status(error || 404).json({ error: error === 403 ? 'Access denied.' : 'Project not found.' });
    return;
  }

  const isOwnerSide = req.user!.role === 'owner' || req.user!.role === 'staff';
  if (isOwnerSide) {
    db.prepare('UPDATE project_messages SET read_by_owner = 1 WHERE project_id = ?').run(project.id as string);
  } else {
    db.prepare('UPDATE project_messages SET read_by_customer = 1 WHERE project_id = ?').run(project.id as string);
  }

  res.json({ ok: true });
});

projectsRouter.post(
  '/:id/files',
  requireAuth,
  uploadLimiter,
  upload.single('file'),
  (req: AuthedRequest, res: Response) => {
    const { error, project } = getAuthorizedProject(String(req.params.id), req.user!.id, req.user!.role);
    if (error || !project) {
      if (req.file) fs.unlink(req.file.path, () => {});
      res.status(error || 404).json({ error: error === 403 ? 'Access denied.' : 'Project not found.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }

    const isOwnerSide = req.user!.role === 'owner' || req.user!.role === 'staff';
    const category =
      isOwnerSide && req.body?.category === 'deliverable' ? 'deliverable' : 'attachment';

    const fileId = generateId('pf');
    const now = new Date().toISOString();
    const downloadUrl = `/api/projects/files/${fileId}/download`;

    db.prepare(
      `INSERT INTO project_files (id, project_id, uploader_id, file_name, stored_name, mime_type, size_bytes, category, url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      fileId,
      project.id as string,
      req.user!.id,
      req.file.originalname,
      req.file.filename,
      req.file.mimetype || 'application/octet-stream',
      req.file.size,
      category,
      downloadUrl,
      now
    );

    const fileRow = db.prepare('SELECT * FROM project_files WHERE id = ?').get(fileId);
    broadcastToProject(project.id as string, project.customer_id as string, {
      type: 'file:uploaded',
      projectId: project.id,
      file: fileRow,
    });

    res.status(201).json({ file: fileRow });
  }
);

projectsRouter.get('/files/:fileId/download', requireAuth, (req: AuthedRequest, res: Response) => {
  const fileRow = db
    .prepare(
      `SELECT f.*, p.customer_id
       FROM project_files f
       JOIN projects p ON p.id = f.project_id
       WHERE f.id = ?`
    )
    .get(String(req.params.fileId)) as
    | {
        id: string;
        file_name: string;
        stored_name: string;
        category: string;
        customer_id: string;
      }
    | undefined;

  if (!fileRow) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const isOwnerSide = req.user!.role === 'owner' || req.user!.role === 'staff';
  if (!isOwnerSide && fileRow.customer_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const baseDir = fileRow.category === 'deliverable' ? DELIVERABLES_DIR : PROJECT_FILES_DIR;
  const safePath = resolveSafeFilePath(baseDir, fileRow.stored_name);
  if (!safePath || !safePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'File no longer exists on disk.' });
    return;
  }

  res.download(safePath, fileRow.file_name);
});

projectsRouter.post('/:id/change-request', requireAuth, (req: AuthedRequest, res: Response) => {
  const { error, project } = getAuthorizedProject(String(req.params.id), req.user!.id, req.user!.role);
  if (error || !project) {
    res.status(error || 404).json({ error: error === 403 ? 'Access denied.' : 'Project not found.' });
    return;
  }

  const description = String(req.body?.description || '').trim();
  if (description.length < 5 || description.length > 4000) {
    res.status(400).json({ error: 'Please describe the requested changes (5 to 4,000 characters).' });
    return;
  }

  const now = new Date().toISOString();
  const crId = generateId('cr');
  const msgId = generateId('msg');

  db.transaction(() => {
    db.prepare(
      `INSERT INTO project_change_requests (id, project_id, customer_id, description, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`
    ).run(crId, project.id as string, req.user!.id, description, now);

    db.prepare(
      `INSERT INTO project_messages (
         id, project_id, sender_id, sender_role, content, read_by_customer, read_by_owner, created_at
       ) VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
    ).run(msgId, project.id as string, req.user!.id, req.user!.role, `Change Request:\n${description}`, now);

    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, project.id as string);
  })();

  notifyAllOwnersAndStaff({
    type: 'change_request',
    title: `Change Request on ${project.name}`,
    body: `${req.user!.username} requested changes: ${description.slice(0, 120)}`,
    linkPath: `owner/project/${project.id}`,
  });

  const message = db
    .prepare(
      `SELECT m.*, u.username as sender_username, p.display_name as sender_display_name
       FROM project_messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE m.id = ?`
    )
    .get(msgId);

  broadcastToProject(project.id as string, project.customer_id as string, {
    type: 'message:new',
    projectId: project.id,
    message,
  });

  res.status(201).json({ ok: true, id: crId });
});
