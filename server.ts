import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { initDatabase } from './server/db.ts';
import { setupWebSocketServer } from './server/realtime.ts';
import { accountRouter } from './server/routes/account.ts';
import { authRouter, handleGoogleOAuthCallback } from './server/routes/auth.ts';
import { billingRouter } from './server/routes/billing.ts';
import { ownerRouter } from './server/routes/owner.ts';
import { projectsRouter } from './server/routes/projects.ts';
import { handleStripeWebhookEvent } from './server/stripe.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);

// Stripe Webhook must receive raw body before express.json()
app.post(
  '/api/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  (req: Request, res: Response) => {
    const signature = String(req.headers['stripe-signature'] || '');
    const result = handleStripeWebhookEvent(req.body as Buffer, signature);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ received: true });
  }
);

app.use(express.json({ limit: '2mb' }));

// Google OAuth callback routes (handles trailing slash variations)
app.get(['/auth/google/callback', '/auth/google/callback/'], handleGoogleOAuthCallback);

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/account', accountRouter);
app.use('/api/billing', billingRouter);
app.use('/api/owner', ownerRouter);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'BuildPromptAI' });
});

// Error handler for multer & JSON parsing
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'message' in err) {
    res.status(400).json({ error: String((err as { message: unknown }).message) });
    return;
  }
  res.status(500).json({ error: 'Internal server error.' });
});

const PORT = Number(process.env.PORT || 3000);
const server = http.createServer(app);
setupWebSocketServer(server);

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*splat', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BuildPromptAI server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
