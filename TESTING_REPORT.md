# BuildPromptAI — Application Testing Report

This report records only tests actually executed against the BuildPromptAI codebase and running server, along with features requiring external service credentials.

---

## 1. Automated Build & Type Checks Executed

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| TypeScript static check | `npm run lint` (`tsc --noEmit`) | **PASS** | Fixed initial `nodemailer.Transporter` and `onRefreshBootstrap` type mismatches before re-running. |
| Production bundle build | `npm run build` (`vite build`) | **PASS** | Compiled client bundle into `dist/` with assets copied cleanly. |

---

## 2. End-to-End Backend, Database & WebSocket Tests Executed (`tests/e2e.ts`)

Executed against `NODE_ENV=production node server.ts` on isolated test port `3099` with a clean SQLite database:

| Test Case | Result | Observed Verification |
| --- | --- | --- |
| Server health check (`/api/health`) | **PASS** | HTTP 200 `{ status: "ok", service: "BuildPromptAI" }`. |
| Registration & starter credit grant | **PASS** | HTTP 201; new account created with `scrypt` hashed password and `100` starter credits. |
| First-run owner claim & infinite credits | **PASS** | Claimed once (`role = "owner"`, `credit_is_infinite = 1`), auto-configured `support_email`, and blocked duplicate claim (`403`). |
| Email verification flow | **PASS** | Verified token via `POST /api/auth/verify-email` (`email_verified = 1`). |
| Forgot password, reset & username login | **PASS** | Generated reset token, reset password, and logged in with username + new password (`200`). |
| Owner dashboard authorization | **PASS** | Customer account blocked from `/api/owner/overview` (`403`). |
| Project submission & atomic credit deduction | **PASS** | *(Initially failed with `500` due to FK insert ordering of `credit_transactions` before `projects`; fixed in `server/routes/projects.ts` and re-tested)* -> HTTP 201; balance deducted `100 -> 75`. |
| Customer project isolation | **PASS** | Customer 2 blocked from reading Customer 1 project (`403`). |
| Free watermark lock enforcement | **PASS** | Free user attempt to disable watermark rejected server-side (`403 PRO_REQUIRED`). |
| Real-time WebSocket updates | **PASS** | Customer WebSocket received live `project:updated`, `checklist:updated`, `notification:new`, and `message:new` events as Owner updated status, checklist, and chat. |
| URL validation & website publishing | **PASS** | Unsafe `javascript:alert(1)` URL rejected (`400`); valid `https://` URL published (`status = "Published"`, `watermark_enabled = 1`). |
| Atomic credit refund | **PASS** | Owner refund restored `25` credits to Customer 1 (`75 -> 100`). |
| Complete platform ZIP export | **PASS** | Owner exported downloadable ZIP archive (`495,786` bytes). |

---

## 3. Tests Not Yet Performed / Requiring External Credentials

| Feature | Status | Requirement |
| --- | --- | --- |
| Live Google OAuth 2.0 Sign-In popup | **Requires External Credentials** | Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in AI Studio Secrets and add `<APP_URL>/auth/google/callback` in Google Cloud Console. |
| Live Stripe Checkout & Webhook verification | **Requires External Credentials** | Configure `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (and optional Price IDs) to test real card checkout and Pro watermark removal activation via `/api/webhooks/stripe`. |
| Outgoing SMTP Email notifications | **Requires External Credentials** | Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`; without SMTP, verification and password reset fall back to preview codes. |
| Cross-device manual browser UI QA | **Not Yet Performed** | Interactive visual inspection across iOS/Android/Windows/macOS browsers after deploying or opening the preview URL. |
