# Publishing Kotha Studio on Vercel

The client is a static Vercel build. The API runs on Vercel Functions. MongoDB
Atlas stores accounts, shared collaboration rooms, and rate-limit counters;
no separate realtime host is required. Secrets live in the Vercel project,
never in the repo.

## 1. Database — MongoDB Atlas

1. Create a free M0 cluster.
2. **Database Access** → add a user; note the password.
3. **Network Access** → allow `0.0.0.0/0` (Vercel Functions have no fixed IPs),
   or add Vercel's outbound addresses where your plan provides them.
4. **Connect → Drivers** → copy the connection string. Replace `<password>`.
   Keep the database name `kotha`. Paste this as `MONGO_URI`.

## 2. Vercel project

1. Push code to `main` (`git@github.com:PrajwalBasnet0219/Kotha.git`).
2. **Add New → Project**, import the repo:
   - Root Directory: `kotha-studio`
   - Framework: Other (`kotha-studio/vercel.json` supplies build + routing)
   - Production Branch: `main`
3. `vercel.json` sets:
   - Build: `npm run build:shared && npm run build -w client`
   - Output: `client/dist`
   - `/api/*` → `api/index.ts` (Express app)
   - Everything else → `index.html` (SPA)
4. Environment variables (**Settings → Environment Variables**, Production):
   - `MONGO_URI` — Atlas string from step 1.
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — independent random strings of
     at least 32 characters each:
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
   - `CLIENT_URL` — the site URL, e.g. `https://kotha-studio-kappa.vercel.app`.
   - `OWNER_EMAILS` — comma-separated admin addresses, provisioned server-side.
     Admins are never created by public registration or by a client-supplied
     invite code.
   - `EMAIL_VERIFICATION_REQUIRED=true`.
   - `RESEND_API_KEY` and `MAIL_FROM`, or `SMTP_*`; see step 3.
   - `TRUST_PROXY=1`; Vercel terminates TLS and forwards a trusted proxy hop.
   - Leave `VITE_API_URL` empty: the client calls `/api/v1` on its own origin.
   - Leave `VITE_COLLAB_URL` unset; live rooms use the API's shared `/api/v1`
     endpoints, not a same-origin WebSocket function.
5. Deploy, then open `https://YOUR-SITE/api/v1/health`. `GET /api/health`
   also works.

### Vercel-compatible realtime + polling

Live rooms are no longer confined to one serverless instance's memory. The
server stores each room's latest scene, version, members, and short-lived
presence in MongoDB. The editor polls a membership-checked scene endpoint;
join/scene/cursor/invite/leave calls are ordinary Vercel API requests. Conflict
resolution is shared last-completed-write-wins per room, with increasing scene
versions so stale polls cannot replace a newer scene. Vercel Fluid compute is
not required to keep a WebSocket alive.

Studio sync still pushes local edits immediately. Periodic and focus checks
send `If-None-Match`; `GET /api/v1/studio/sync` returns `304 Not Modified`
when its private per-user ETag is unchanged, or only a changed authorized
snapshot. Slower polling remains as recovery for missed offline periods. Other
limiters share atomic MongoDB fixed-window counters across Vercel instances.

## 3. Email verification (6-digit codes)

Sign-up, password reset, and admin password change all send a random 6-digit
code by email. Codes expire after five minutes, allow five attempts, and share
per-account, per-IP, and per-email throttles. Reset requests return the same
reply whether or not an address is registered.

### A. Resend over HTTPS (recommended)

Vercel Functions block outbound SMTP on ports 25 and 587; Resend sends over
HTTPS. A free tier exists.

1. Create a free account at resend.com.
2. **Domains** → verify your domain (or use `onboarding@resend.dev` for testing).
3. `MAIL_FROM` must use a verified address.
4. **API Keys** → create a key.
5. Set:
   - `RESEND_API_KEY` = the key
   - `MAIL_FROM` = `Kotha Studio <your-gmail@gmail.com>` (or a verified address
     on your domain)
6. `SMTP_*` is optional; the server tries Resend first, then SMTP.
   `GET /api/v1/health` shows `mail: "resend"` when it is active.

### B. SMTP (only if outbound SMTP is allowed)

1. Enable 2-Step Verification in your mailbox and create an app password.
2. Set:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `465`
   - `SMTP_USER` = your mailbox address
   - `SMTP_PASS` = the app password, not your mailbox password
   - `MAIL_FROM` = `Kotha Studio <your-gmail@gmail.com>`

### Test the flow

`/signup` → enter a real inbox → send code → check inbox → enter the 6-digit
code → account created. Forgot-password on `/signin` uses the same code. Admin
password change (`POST /api/v1/admin/users/password`, then
`POST /api/v1/admin/users/password/verify`) sends the code to the admin's own
inbox; it is not sent to the target user's inbox.

Without a provider the API logs the code (development only); production needs
`RESEND_API_KEY` or `SMTP_*`. Login stays email + password — no email code.

## 4. Google login — not used

Accounts are created with email + password plus a 6-digit inbox code for
sign-up, password reset, and admin password change. No `GOOGLE_*` or
`VITE_GOOGLE_CLIENT_ID` keys are needed. Admin accounts are provisioned
server-side, never created by Google self-signup.

## 5. Local `.env` (not committed)

`kotha-studio/server/.env` is read by the server; `kotha-studio/client/.env`
is read by Vite. `kotha-studio/.env` can hold shared local values. `.gitignore`
excludes environment files. Never commit app passwords, API keys, JWT secrets,
or environment files.

## 6. Verify

```bash
curl https://YOUR-SITE/api/v1/health
npm run typecheck
npm test
npm run build
```
