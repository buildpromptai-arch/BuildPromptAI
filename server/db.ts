import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const AVATARS_DIR = path.resolve(UPLOADS_DIR, 'avatars');
export const PROJECT_FILES_DIR = path.resolve(UPLOADS_DIR, 'projects');
export const DELIVERABLES_DIR = path.resolve(UPLOADS_DIR, 'deliverables');

for (const dir of [DATA_DIR, UPLOADS_DIR, AVATARS_DIR, PROJECT_FILES_DIR, DELIVERABLES_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'buildpromptai.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      google_id TEXT UNIQUE,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'staff', 'owner')),
      email_verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT,
      reset_token TEXT,
      reset_expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      avatar_url TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      company TEXT DEFAULT '',
      theme_preference TEXT NOT NULL DEFAULT 'dark' CHECK(theme_preference IN ('dark', 'light', 'system')),
      notify_progress INTEGER NOT NULL DEFAULT 1,
      notify_messages INTEGER NOT NULL DEFAULT 1,
      notify_published INTEGER NOT NULL DEFAULT 1,
      notify_billing INTEGER NOT NULL DEFAULT 1,
      privacy_public_profile INTEGER NOT NULL DEFAULT 0,
      disable_watermark INTEGER NOT NULL DEFAULT 0,
      pending_email TEXT DEFAULT '',
      email_change_token TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_agent TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      project_code TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assigned_staff_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      prompt TEXT NOT NULL,
      tier_key TEXT NOT NULL DEFAULT 'medium' CHECK(tier_key IN ('small', 'medium', 'large', 'custom')),
      credit_cost INTEGER NOT NULL DEFAULT 25,
      credit_status TEXT NOT NULL DEFAULT 'paid' CHECK(credit_status IN ('paid', 'refunded', 'quoted', 'waived')),
      status TEXT NOT NULL DEFAULT 'New Request' CHECK(status IN (
        'New Request', 'Reviewing', 'In Progress', 'Waiting for Customer',
        'Testing', 'Ready to Publish', 'Published', 'Completed', 'Cancelled'
      )),
      is_actively_working INTEGER NOT NULL DEFAULT 0,
      latest_progress_message TEXT DEFAULT 'Your request has been received. BuildPromptAI is preparing your project.',
      preview_url TEXT DEFAULT '',
      published_url TEXT DEFAULT '',
      zip_url TEXT DEFAULT '',
      apk_url TEXT DEFAULT '',
      delivery_notes TEXT DEFAULT '',
      watermark_enabled INTEGER NOT NULL DEFAULT 1,
      colors_branding TEXT DEFAULT '',
      requested_pages TEXT DEFAULT '',
      mobile_friendly INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS project_checklists (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed')),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_messages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL,
      content TEXT NOT NULL,
      attachment_url TEXT DEFAULT '',
      attachment_name TEXT DEFAULT '',
      read_by_customer INTEGER NOT NULL DEFAULT 0,
      read_by_owner INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      category TEXT NOT NULL DEFAULT 'attachment' CHECK(category IN ('attachment', 'deliverable')),
      url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_deliveries (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      published_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      website_name TEXT NOT NULL,
      final_url TEXT NOT NULL,
      preview_url TEXT DEFAULT '',
      zip_url TEXT DEFAULT '',
      apk_url TEXT DEFAULT '',
      delivery_notes TEXT DEFAULT '',
      watermark_applied INTEGER NOT NULL DEFAULT 1,
      published_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_change_requests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'acknowledged', 'completed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance INTEGER NOT NULL DEFAULT 0,
      is_infinite INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      type TEXT NOT NULL CHECK(type IN ('signup_bonus', 'monthly_grant', 'purchased', 'spent', 'refunded', 'admin_adjustment')),
      amount INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      plan TEXT NOT NULL DEFAULT 'free' CHECK(plan IN ('free', 'pro', 'business')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'canceled', 'past_due', 'trialing')),
      stripe_customer_id TEXT DEFAULT '',
      stripe_subscription_id TEXT DEFAULT '',
      current_period_end TEXT DEFAULT '',
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stripe_session_id TEXT UNIQUE,
      stripe_payment_intent_id TEXT DEFAULT '',
      kind TEXT NOT NULL CHECK(kind IN ('subscription', 'credits')),
      plan_or_pack TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'succeeded', 'failed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_path TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'answered', 'closed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'feature', 'maintenance')),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_projects_customer ON projects(customer_id);
    CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
    CREATE INDEX IF NOT EXISTS idx_messages_project ON project_messages(project_id);
    CREATE INDEX IF NOT EXISTS idx_checklists_project ON project_checklists(project_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_transactions_user ON credit_transactions(user_id);
  `);

  const now = new Date().toISOString();
  const defaultSettings: Record<string, string> = {
    app_name: 'BuildPromptAI',
    tagline: 'Your idea. Our build. Your website.',
    support_email: process.env.OWNER_EMAIL?.trim().toLowerCase() || '',
    watermark_text: 'Built with BuildPromptAI',
    watermark_enabled_globally: 'true',
    starter_credits: '100',
    credit_cost_small: '10',
    credit_cost_medium: '25',
    credit_cost_large: '50',
    credit_cost_custom: '0',
    plan_free_price: '0',
    plan_free_credits: '100',
    plan_free_max_active: '2',
    plan_pro_price: '29',
    plan_pro_credits: '300',
    plan_pro_max_active: '5',
    plan_business_price: '79',
    plan_business_credits: '1000',
    plan_business_max_active: '15',
    credit_pack_small_credits: '50',
    credit_pack_small_price: '15',
    credit_pack_medium_credits: '150',
    credit_pack_medium_price: '39',
    credit_pack_large_credits: '500',
    credit_pack_large_price: '99',
    authorized_owner_emails: JSON.stringify(
      process.env.OWNER_EMAIL ? [process.env.OWNER_EMAIL.trim().toLowerCase()] : []
    ),
    authorized_staff_emails: JSON.stringify([]),
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO owner_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(defaultSettings)) {
      insertSetting.run(k, v, now);
    }
  });
  tx();
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM owner_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const result: Record<string, string> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

export function getSetting(key: string, fallback = ''): string {
  const row = db
    .prepare('SELECT value FROM owner_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO owner_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

export const DEFAULT_CHECKLIST_STEPS = [
  'Request received.',
  'Reviewing your prompt.',
  'Planning website structure.',
  'Creating homepage.',
  'Building additional pages.',
  'Designing navigation.',
  'Adding requested features.',
  'Testing website functionality.',
  'Fixing discovered bugs.',
  'Preparing final website.',
  'Publishing website.',
];
