import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import { db } from './db.ts';

export const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return resolve(false);
    const [salt, keyHex] = parts;
    const keyBuf = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== keyBuf.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derivedKey, keyBuf));
    });
  });
}

export function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateId(prefix = ''): string {
  const raw = crypto.randomUUID();
  return prefix ? `${prefix}_${raw}` : raw;
}

export function generateProjectCode(): string {
  const num = crypto.randomInt(1000, 99999);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BP-${num}-${suffix}`;
}

export function validateSafeHttpUrl(rawUrl: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: false, error: 'URL cannot be empty.' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Only http:// and https:// URLs are permitted.' };
    }
    if (!parsed.hostname || parsed.hostname.length < 3) {
      return { valid: false, error: 'Invalid URL hostname.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'Invalid URL format. Include https:// or http://.' };
  }
}

export function resolveSafeFilePath(baseDir: string, fileName: string): string | null {
  const sanitized = path.basename(fileName);
  const resolved = path.resolve(baseDir, sanitized);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function createSession(userId: string, req: Request): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  const ip = String(req.ip || req.socket.remoteAddress || '').slice(0, 64);

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, user_agent, ip_address, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, ua, ip, now.toISOString(), expires.toISOString());

  return rawToken;
}

export function setSessionCookie(res: Response, req: Request, token: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (process.env.APP_URL || '').startsWith('https://');
  const maxAge = 30 * 24 * 60 * 60;
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `bp_session=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=None; Secure; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `bp_session=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax`
    );
  }
}

export function clearSessionCookie(res: Response, req: Request): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (process.env.APP_URL || '').startsWith('https://');
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      'bp_session=; HttpOnly; Path=/; Max-Age=0; SameSite=None; Secure; Partitioned'
    );
  } else {
    res.setHeader('Set-Cookie', 'bp_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  }
}

export function parseSessionTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(';');
    for (const c of cookies) {
      const [rawKey, ...rest] = c.trim().split('=');
      if (rawKey === 'bp_session') {
        const val = rest.join('=').trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return null;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  username: string;
  role: 'customer' | 'staff' | 'owner';
  email_verified: number;
  display_name: string;
  avatar_url: string;
  session_token_hash: string;
}

export function resolveAuthenticatedUser(token: string | null): AuthenticatedUser | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.username, u.role, u.email_verified, p.display_name, p.avatar_url, s.token_hash as session_token_hash
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, now) as AuthenticatedUser | undefined;
  return row || null;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = parseSessionTokenFromRequest(req);
  const user = resolveAuthenticatedUser(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.user = user;
  next();
}

export function requireOwnerOrStaff(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'owner' && req.user.role !== 'staff') {
    res.status(403).json({ error: 'Owner or authorized staff access required.' });
    return;
  }
  next();
}

export function requireOwnerOnly(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'owner') {
    res.status(403).json({ error: 'Platform owner access required.' });
    return;
  }
  next();
}

export function writeAuditLog(
  actorId: string | null,
  actorEmail: string,
  action: string,
  targetType: string,
  targetId = '',
  details = '',
  ipAddress = ''
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, details, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId('aud'),
    actorId,
    actorEmail,
    action,
    targetType,
    targetId,
    details,
    ipAddress.slice(0, 64),
    new Date().toISOString()
  );
}

const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(windowMs: number, maxRequests: number, keyPrefix: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const hits = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
    if (hits.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}
