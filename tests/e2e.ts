import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3099';

async function req(path: string, opts: RequestInit = {}, token?: string) {
  const headers = new Headers(opts.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(opts.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE}${path}`, { ...opts, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, headers: res.headers };
}

async function runTests() {
  const results: Array<{ name: string; status: 'PASS' | 'FAIL'; detail: string }> = [];

  const record = async (name: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      results.push({ name, status: 'PASS', detail });
      console.log(`PASS: ${name} -> ${detail}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, status: 'FAIL', detail: msg });
      console.error(`FAIL: ${name} -> ${msg}`);
    }
  };

  let ownerToken = '';
  let cust1Token = '';
  let cust2Token = '';
  let projectId = '';
  let checklistItemId = '';
  let resetToken = '';
  let verifyToken = '';

  await record('Health check', async () => {
    const r = await req('/api/health');
    assert.equal(r.status, 200);
    return 'HTTP 200 OK';
  });

  await record('Owner registration + starter credits', async () => {
    const r = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'buildpromptai@gmail.com',
        username: 'owneradmin',
        displayName: 'Platform Owner',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(r.status, 201);
    ownerToken = String(r.json.token);
    verifyToken = String(r.json.previewVerificationToken || '');
    const user = r.json.user as Record<string, unknown>;
    assert.equal(user.credit_balance, 100);
    return 'Registered with 100 starter credits';
  });

  await record('First-run owner claim + infinite credits + support email sync', async () => {
    const r = await req('/api/auth/claim-owner', { method: 'POST', body: '{}' }, ownerToken);
    assert.equal(r.status, 200);
    const user = r.json.user as Record<string, unknown>;
    assert.equal(user.role, 'owner');
    assert.equal(user.credit_is_infinite, 1);

    const boot = await req('/api/auth/bootstrap-status');
    assert.equal(boot.json.hasOwner, true);
    const branding = boot.json.branding as Record<string, unknown>;
    assert.equal(branding.supportEmail, 'buildpromptai@gmail.com');

    // Second claim must be rejected (403)
    const r2 = await req('/api/auth/claim-owner', { method: 'POST', body: '{}' }, ownerToken);
    assert.equal(r2.status, 403);
    return 'Owner claimed once, infinite credits enabled, support email auto-set, second claim blocked (403)';
  });

  await record('Email verification flow', async () => {
    assert.ok(verifyToken.length > 5);
    const r = await req('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token: verifyToken }),
    });
    assert.equal(r.status, 200);
    const user = r.json.user as Record<string, unknown>;
    assert.equal(user.email_verified, 1);
    return 'Email verified via token';
  });

  await record('Customer 1 registration & login + password reset', async () => {
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'customer1@gmail.com',
        username: 'customerone',
        displayName: 'Customer One',
        password: 'CustomerPass123!',
      }),
    });
    assert.equal(reg.status, 201);
    cust1Token = String(reg.json.token);

    const forgot = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: 'customer1@gmail.com' }),
    });
    assert.equal(forgot.status, 200);
    resetToken = String(forgot.json.previewResetToken || '');
    assert.ok(resetToken.length > 5);

    const reset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: resetToken, newPassword: 'NewCustomerPass123!' }),
    });
    assert.equal(reset.status, 200);

    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'customerone', password: 'NewCustomerPass123!' }),
    });
    assert.equal(login.status, 200);
    cust1Token = String(login.json.token);
    return 'Registration, forgot/reset password, and login verified';
  });

  await record('Customer 2 registration & owner access isolation (403 checks)', async () => {
    const reg2 = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'customer2@gmail.com',
        username: 'customertwo',
        password: 'CustomerPass456!',
      }),
    });
    assert.equal(reg2.status, 201);
    cust2Token = String(reg2.json.token);

    // Customer cannot access /api/owner/overview
    const ownerAttempt = await req('/api/owner/overview', {}, cust1Token);
    assert.equal(ownerAttempt.status, 403);
    return 'Non-owner blocked from owner dashboard endpoints (403)';
  });

  await record('Project submission + atomic credit deduction', async () => {
    const sub = await req(
      '/api/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Apex Coffee Roasters',
          prompt: 'Build a dark-mode specialty coffee storefront with subscription beans, brew guides, and contact page.',
          tierKey: 'medium',
          requestedPages: 'Home, Shop, Brew Guides, Contact',
          colorsBranding: 'Charcoal and espresso gold',
          mobileFriendly: true,
        }),
      },
      cust1Token
    );
    assert.equal(sub.status, 201);
    const proj = sub.json.project as Record<string, unknown>;
    projectId = String(proj.id);
    assert.equal(proj.credit_cost, 25);
    assert.equal(proj.credit_status, 'paid');

    const me = await req('/api/auth/me', {}, cust1Token);
    assert.equal((me.json.user as Record<string, unknown>).credit_balance, 75);
    return `Project ${proj.project_code} created; credits deducted 100 -> 75`;
  });

  await record('Customer project isolation (Customer 2 cannot read Customer 1 project)', async () => {
    const r = await req(`/api/projects/${projectId}`, {}, cust2Token);
    assert.equal(r.status, 403);
    return 'Customer 2 blocked from viewing Customer 1 project (403)';
  });

  await record('Free watermark lock enforcement (403 PRO_REQUIRED)', async () => {
    const r = await req(
      '/api/account/customization',
      { method: 'PATCH', body: JSON.stringify({ disableWatermark: true }) },
      cust1Token
    );
    assert.equal(r.status, 403);
    assert.equal(r.json.code, 'PRO_REQUIRED');
    return 'Free user watermark removal rejected server-side with PRO_REQUIRED';
  });

  await record('Real-time WebSocket delivery of owner checklist & chat updates', async () => {
    const wsUrl = BASE.replace('http://', 'ws://') + `/ws?token=${encodeURIComponent(cust1Token)}`;
    const ws = new WebSocket(wsUrl);
    const events: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket timeout')), 5000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'subscribe_project', projectId }));
      });
      ws.on('message', (data) => {
        const parsed = JSON.parse(String(data)) as { type: string };
        events.push(parsed.type);
        if (events.includes('checklist:updated') && events.includes('message:new')) {
          clearTimeout(timer);
          resolve();
        }
      });
      ws.on('error', reject);

      setTimeout(async () => {
        const detail = await req(`/api/projects/${projectId}`, {}, ownerToken);
        const list = detail.json.checklist as Array<{ id: string }>;
        checklistItemId = list[1].id;

        await req(
          `/api/owner/projects/${projectId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'In Progress',
              isActivelyWorking: true,
              latestProgressMessage: 'Reviewing your coffee storefront prompt.',
            }),
          },
          ownerToken
        );

        await req(
          `/api/owner/projects/${projectId}/checklist/${checklistItemId}`,
          { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) },
          ownerToken
        );

        await req(
          `/api/projects/${projectId}/messages`,
          { method: 'POST', body: JSON.stringify({ content: 'Started building your homepage!' }) },
          ownerToken
        );
      }, 250);
    });

    ws.close();
    return `Received WebSocket events: ${events.join(', ')}`;
  });

  await record('URL validation + Website publishing + Free watermark applied', async () => {
    const badPub = await req(
      `/api/owner/projects/${projectId}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({ websiteName: 'Apex Coffee', finalUrl: 'javascript:alert(1)' }),
      },
      ownerToken
    );
    assert.equal(badPub.status, 400);

    const goodPub = await req(
      `/api/owner/projects/${projectId}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({
          websiteName: 'Apex Coffee Roasters',
          finalUrl: 'https://apexcoffee.example.com',
          deliveryNotes: 'Completed responsive storefront and menu.',
        }),
      },
      ownerToken
    );
    assert.equal(goodPub.status, 200);
    const p = goodPub.json.project as Record<string, unknown>;
    assert.equal(p.status, 'Published');
    assert.equal(p.published_url, 'https://apexcoffee.example.com/');
    assert.equal(p.watermark_enabled, 1);
    return 'Unsafe URL rejected (400); valid URL published with Free watermark enforced';
  });

  await record('Credit refund transaction', async () => {
    const refund = await req(
      `/api/owner/projects/${projectId}/refund`,
      { method: 'POST', body: JSON.stringify({ reason: 'E2E refund test' }) },
      ownerToken
    );
    assert.equal(refund.status, 200);

    const me = await req('/api/auth/me', {}, cust1Token);
    assert.equal((me.json.user as Record<string, unknown>).credit_balance, 100);
    return '25 credits refunded cleanly (75 -> 100)';
  });

  await record('Owner downloadable platform ZIP export', async () => {
    const res = await fetch(`${BASE}/api/owner/export-source-zip`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(res.status, 200);
    const buf = await res.arrayBuffer();
    assert.ok(buf.byteLength > 10000);
    return `ZIP exported (${buf.byteLength} bytes)`;
  });

  console.log('\nSUMMARY:', JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.status === 'FAIL');
  if (failed.length > 0) {
    process.exit(1);
  }
}

void runTests();
