# BuildPromptAI

**Tagline:** Your idea. Our build. Your website.

BuildPromptAI is a full-stack, owner-operated AI website-building platform. Customers submit detailed website prompts and attachments, watch live owner-controlled checklist progress and active-work indicators in real time, communicate inside an isolated project chat, and receive their published website URL, preview, and downloadable deliverables.

---

## Core Workflow

1. **Customer Submits Prompt**: Customer enters project name, detailed prompt, pages, branding, and reference files; credits are atomically deducted in SQLite.
2. **Owner Receives Request**: Project appears in the private Owner Building Studio with customer details, prompt, and notifications.
3. **Owner Builds Website**: Owner toggles **Start Active Building** (activating the live circular loading ring on the customer's screen), chats directly with the customer, and manually marks checklist steps complete in real time over WebSockets.
4. **Owner Publishes Website**: Owner enters and validates the Final Website URL, Preview URL, optional ZIP/APK links, and Delivery Notes. Watermark rules (`Built with BuildPromptAI`) are enforced server-side based on verified Pro/Business subscriptions.
5. **Customer Receives Live Delivery**: Customer sees the live iframe preview, URL, copy/open/download actions, and can submit change requests.

---

## Architecture & Database

- **Frontend**: React 19, Vite, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js + Express (`server.ts`) + WebSockets (`ws`)
- **Database**: Persistent SQLite (`data/buildpromptai.db` via `better-sqlite3`, WAL mode, foreign keys)
- **Tables**: `users`, `user_profiles`, `sessions`, `projects`, `project_checklists`, `project_messages`, `project_files`, `project_deliveries`, `project_change_requests`, `credit_wallets`, `credit_transactions`, `subscriptions`, `payments`, `notifications`, `support_tickets`, `support_ticket_messages`, `announcements`, `owner_settings`, `audit_logs`

---

## Owner Setup Instructions

1. Start the application and register or sign in with your chosen Gmail/email account.
2. If no owner exists yet, click **Claim Platform Ownership** on the First-Run Owner Setup banner (if `OWNER_SETUP_KEY` is set in Secrets, enter that key).
3. Once claimed:
   - Your account receives `owner` role and **∞ Unlimited Credits**.
   - Your verified email is automatically set as the platform **Support Email** (editable anytime in **Owner Studio → Owner Settings**).
   - You can authorize additional Gmail addresses as Owners or Staff (with infinite credits) inside **Owner Studio → Owner Settings → Authorized Owner & Staff Accounts**.

---

## Environment Variables (`.env.example`)

Configure these in AI Studio **Secrets** or your hosting environment:

- `APP_URL`: Deployed or development URL of the app
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`: Google OAuth 2.0 credentials for Google Sign-In
- `OWNER_EMAIL`: Optional pre-authorized owner Gmail address
- `OWNER_SETUP_KEY`: Optional secret key required during first-run owner claim
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID`, `STRIPE_BUSINESS_PRICE_ID`: Stripe Checkout & verified webhook integration
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Optional SMTP server for outgoing emails

### Google OAuth Authorized Redirect URIs

Add your callback URLs in Google Cloud Console (`https://console.cloud.google.com/apis/credentials`):
- `<APP_URL>/auth/google/callback`

### Stripe Webhook Endpoint

Point your Stripe webhook to:
- `<APP_URL>/api/webhooks/stripe`

---

## Running & Deployment

```bash
# Development (Express + WebSockets + Vite middleware on port 3000)
npm run dev

# Type-check
npm run lint

# Production build & start
npm run build
npm start
```
