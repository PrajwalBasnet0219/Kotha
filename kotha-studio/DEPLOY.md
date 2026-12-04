# Publishing Kotha Studio today (Render full stack + MongoDB Atlas)

One service hosts both the built client and the API, plus a managed MongoDB.
Gmail verification works once Gmail SMTP is filled in. No secrets go in the
repo — put them in the Render dashboard. `render.yaml` at
`kotha-studio/render.yaml` is the blueprint.

## 1. Database — MongoDB Atlas (free)

1. Create a free M0 cluster.
2. **Database Access** → add a user; note password.
3. **Network Access** → allow `0.0.0.0/0` (Render has no static IP on starter)
   or Render's outbound IPs.
4. **Connect → Drivers** → copy the connection string. Replace `<password>`.
   Keep the database name `kotha`. You'll paste this as `MONGO_URI`.

## 2. Render web service

1. Push code to `main` (`git@github.com:PrajwalBasnet0219/Kotha.git`).
2. Render → **New + → Blueprint**, pick the repo; it reads
   `kotha-studio/render.yaml`. Or **New + → Web Service** manually:
   - Root Directory: `kotha-studio`
   - Build Command: `npm ci && npm run build`
   - Start Command: `npm run start`
   - Health Check Path: `/api/health`
   - Node `22`
3. Fill secrets (**Environment**):
   - `MONGO_URI` — Atlas string from step 1.
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — long random strings
     (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - `CLIENT_URL` — the Render URL, e.g. `https://kotha-studio.onrender.com`
     (set after first deploy, then redeploy).
   - `ADMIN_INVITE_CODE` — admin invite; admins are provisioned by Gritfeat,
     never self-signed-up.
4. Deploy. The client is served by the same service; the SPA falls back to
   `index.html`, and `/api/*` hits the API. Frontend uses a relative `/api/v1`
   (`VITE_API_URL` empty).

## 3. Gmail verification (4-digit codes for sign-up + reset + admin)

Sign-up, password reset, and admin password change all send a random 4-digit
code to Gmail. Real delivery needs Gmail SMTP. **You said you have the app
password.**

1. Gmail account → enable 2-Step Verification.
2. Google Account → **Security → 2-Step Verification → App passwords** → create
   an app password (name it "Kotha Studio"). Copy the 16-character password.
3. In Render set:
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `465`  (secure; `587` uses STARTTLS if you prefer)
   - `SMTP_USER` = your Gmail address
   - `SMTP_PASS` = the **app password**, not your Gmail password
   - `MAIL_FROM` = e.g. `Kotha Studio <your-gmail@gmail.com>`
4. Redeploy. Then **test sign-up**: `/signup` → enter a real Gmail → send code
   → check inbox → enter the 4-digit code → account created. Forgot-password on
   `/signin` uses the same code. Admin password change (server,
   `POST /api/admin/users/password` then `POST /api/admin/users/password/verify`)
   sends a code to the target account's Gmail before applying.

If SMTP is unset, the API logs the code instead of sending it (development
only); production must have SMTP filled for real Gmail delivery. **No login
verification** — login stays email + password.

## 4. Optional Google Identity Services

Not required. Email/password + Gmail code is the primary path. If enabling real
Google sign-in, create a Google OAuth **Web** Client ID, add your Render URL to
Authorised JavaScript origins, set `VITE_GOOGLE_CLIENT_ID` (client) and
`GOOGLE_CLIENT_ID` (server). The server verifies the ID token against Google's
keys. Admin is never created by Google self-signup.

## 5. Local `.env` (not committed)

`kotha-studio/.env` (root, read by the server) and `kotha-studio/client/.env`.
See `.env.example`. `.gitignore` excludes `.env*`. Never commit app passwords.

## 6. Verify

```bash
curl https://YOUR-URL.onrender.com/api/health        # {"data":{"ok":true,...}}
npm run typecheck                                    # local sanity
```
