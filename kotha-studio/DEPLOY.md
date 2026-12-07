# Publishing Kotha Studio (Vercel + MongoDB Atlas)

The site is hosted on Vercel: the client is a static build, the API runs as a
Vercel Function, and live co-op runs on a WebSocket Function. MongoDB Atlas
stores the accounts. Secrets live in the Vercel project, never in the repo.

## 1. Database — MongoDB Atlas (free)

1. Create a free M0 cluster.
2. **Database Access** → add a user; note the password.
3. **Network Access** → allow `0.0.0.0/0` (Vercel Functions have no fixed IPs).
4. **Connect → Drivers** → copy the connection string. Replace `<password>`.
   Keep the database name `kotha`. Paste this as `MONGO_URI`.

## 2. Vercel project

1. Push code to `main` (`git@github.com:PrajwalBasnet0219/Kotha.git`).
2. Vercel → **Add New → Project**, import the repo:
   - Root Directory: `kotha-studio`
   - Framework: Other (the settings below come from `vercel.json`)
   - Production Branch: `main`
3. `vercel.json` already sets the build and routing:
   - Build: `npm run build:shared && npm run build -w client`
   - Output: `client/dist`
   - `/api/*` → `api/index.ts` (Express app)
   - `/api/socket-io/*` → `api/socket-io.ts` (Socket.IO relay)
   - Everything else → `index.html` (SPA)
4. Environment variables (**Settings → Environment Variables**, Production):
   - `MONGO_URI` — Atlas string from step 1.
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — long random strings
     (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - `CLIENT_URL` — the site URL, e.g. `https://kotha-studio-kappa.vercel.app`.
   - `ADMIN_INVITE_CODE` — admin invite; admins are provisioned by Gritfeat.
   - `EMAIL_VERIFICATION_REQUIRED=true` (codes are always required; this kept for compat)
   - `RESEND_API_KEY` and `MAIL_FROM` (see step 3), or the `SMTP_*` values.
   - Leave `VITE_API_URL` empty: the client calls `/api/v1` on its own origin.
   - Do **not** set `VITE_COLLAB_URL` — co-op uses the same-origin WebSocket
     function. Production ignores a localhost or `http://` override anyway.
5. Deploy, then open `https://YOUR-SITE/api/v1/health`.

Vercel Functions keep WebSocket connections open on all plans, and Fluid
compute is on by default. A co-op room is held by the function instance that
owns its connections, so the host's next save restores the drawing if a
connection is moved.

## 3. Gmail verification (4-digit codes for sign-up, reset, admin)

Sign-up, password reset, and admin password change all send a random 4-digit
code by email. Pick either delivery path.

### A. Resend over HTTPS (recommended)

Vercel Functions block outbound SMTP on ports 25 and 587; Resend sends over
HTTPS. A free tier exists.

1. Create a free account at resend.com.
2. **Domains** → verify your domain (or use `onboarding@resend.dev` for testing).
   `MAIL_FROM` must use a verified address.
3. **API Keys** → create a key.
4. In Vercel set:
   - `RESEND_API_KEY` = the key
   - `MAIL_FROM` = `Kotha Studio <your-gmail@gmail.com>` (or a verified address
     on your domain)
5. `SMTP_*` is optional; the server tries Resend first, then SMTP.
   `GET /api/v1/health` shows `mail: "resend"` when it is active.

### B. Gmail SMTP (only if outbound SMTP is allowed)

1. Gmail account → enable 2-Step Verification.
2. Google Account → **Security → 2-Step Verification → App passwords** → create
   an app password. Copy the 16-character password.
3. Set:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `465`
   - `SMTP_USER` = your Gmail address
   - `SMTP_PASS` = the **app password**, not your Gmail password
   - `MAIL_FROM` = `Kotha Studio <your-gmail@gmail.com>`

### Test the flow

`/signup` → enter a real Gmail → send code → check inbox → enter the 4-digit
code → account created. Forgot-password on `/signin` uses the same code. Admin
password change (`POST /api/admin/users/password` then
`.../password/verify`) sends a code before applying.

Without a provider the API logs the code (development only); production needs
`RESEND_API_KEY` or `SMTP_*`. Login stays email + password — no email code.

The owner address (`reikuozaki96@gmail.com`) becomes admin after normal signup
and verification. Admin pages stay at `/admin` and `/admin/login`.

## 4. Google login — not used

The product does not use Google sign-in. Accounts are created with email +
password plus a 4-digit code sent to your inbox (sign-up verification,
password reset, and admin password change all use Gmail verification codes).
No `GOOGLE_*` or `VITE_GOOGLE_CLIENT_ID` keys are needed. Admin is never
created by Google self-signup.

## 5. Local `.env` (not committed)

`kotha-studio/server/.env` (read by the server) and `kotha-studio/client/.env`.
`.gitignore` excludes `.env*`. Never commit app passwords or API keys.

## 6. Verify

```bash
curl https://YOUR-SITE/api/v1/health   # {"data":{"ok":true,...}}
npm run typecheck                      # local sanity
```
