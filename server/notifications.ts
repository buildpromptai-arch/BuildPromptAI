import { db } from './db.ts';
import { sendPlatformEmail } from './mailer.ts';
import { broadcastToOwners, broadcastToUser } from './realtime.ts';
import { generateId } from './security.ts';

export type NotificationCategory = 'progress' | 'messages' | 'published' | 'billing' | 'system';

export function createUserNotification(params: {
  userId: string;
  type: string;
  category: NotificationCategory;
  title: string;
  body: string;
  linkPath?: string;
}): void {
  const id = generateId('ntf');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, body, link_path, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, params.userId, params.type, params.title, params.body, params.linkPath || '', now);

  const notification = {
    id,
    user_id: params.userId,
    type: params.type,
    title: params.title,
    body: params.body,
    link_path: params.linkPath || '',
    is_read: 0,
    created_at: now,
  };

  broadcastToUser(params.userId, { type: 'notification:new', notification });

  // Optional SMTP email if user has enabled that notification category
  const userRow = db
    .prepare(
      `SELECT u.email, p.notify_progress, p.notify_messages, p.notify_published, p.notify_billing
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = ?`
    )
    .get(params.userId) as
    | {
        email: string;
        notify_progress: number;
        notify_messages: number;
        notify_published: number;
        notify_billing: number;
      }
    | undefined;

  if (!userRow) return;
  const shouldEmail =
    (params.category === 'progress' && userRow.notify_progress === 1) ||
    (params.category === 'messages' && userRow.notify_messages === 1) ||
    (params.category === 'published' && userRow.notify_published === 1) ||
    (params.category === 'billing' && userRow.notify_billing === 1);

  if (shouldEmail) {
    void sendPlatformEmail(userRow.email, `BuildPromptAI: ${params.title}`, params.body);
  }
}

export function notifyAllOwnersAndStaff(params: {
  type: string;
  title: string;
  body: string;
  linkPath?: string;
}): void {
  const owners = db
    .prepare(`SELECT id, email FROM users WHERE role IN ('owner', 'staff')`)
    .all() as Array<{ id: string; email: string }>;

  const now = new Date().toISOString();
  for (const owner of owners) {
    const id = generateId('ntf');
    db.prepare(
      `INSERT INTO notifications (id, user_id, type, title, body, link_path, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(id, owner.id, params.type, params.title, params.body, params.linkPath || '', now);

    void sendPlatformEmail(owner.email, `BuildPromptAI Owner Alert: ${params.title}`, params.body);
  }

  broadcastToOwners({
    type: 'notification:new',
    notification: {
      id: generateId('ntf'),
      type: params.type,
      title: params.title,
      body: params.body,
      link_path: params.linkPath || '',
      is_read: 0,
      created_at: now,
    },
  });
}
