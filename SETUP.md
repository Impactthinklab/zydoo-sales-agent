# Go-live setup

Already done: Supabase project `zydoo-sales-agent` (Singapore) with the database, this repo, and the Vercel project `zydoo-sales-agent` (team Zydoo) with domain agent.zydoo.ai.

## 0. Connect Vercel to GitHub

Vercel → project `zydoo-sales-agent` → **Settings → Git → Connect Git Repository** → GitHub → `Impactthinklab/zydoo-sales-agent`. Every push to `main` then deploys automatically.

## 1. Google Cloud: Gmail API (about 15 min)

1. Go to https://console.cloud.google.com signed in as a zydoo.ai admin. Create a project: `zydoo-sales-agent`.
2. **APIs & Services → Library** → enable **Gmail API**.
3. **APIs & Services → OAuth consent screen** → User type **Internal** → app name "Zydoo Sales Agent", support email sales@zydoo.ai → save.
4. **Credentials → Create credentials → OAuth client ID** → type **Web application**.
   - Authorised redirect URI: `https://agent.zydoo.ai/api/gmail/callback`
5. Copy the **Client ID** and **Client secret** into Vercel (step 3).

Permissions requested: `gmail.send` and `gmail.modify` (read and label the inbox). Nothing else.

## 2. Supabase keys

Supabase → project `zydoo-sales-agent` → **Project Settings → API keys**. Copy the **service_role / secret** key into Vercel as `SUPABASE_SERVICE_ROLE_KEY`.

Supabase → **Authentication → URL Configuration**:
- Site URL: `https://agent.zydoo.ai`
- Redirect URLs: `https://agent.zydoo.ai/auth/callback`

## 3. Vercel environment variables

Vercel → project → **Settings → Environment Variables**. Mark secrets as **Sensitive**.

| Variable | Value |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | from step 2 |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API keys (needs billing) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from step 1 |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | optional: create a bot with @BotFather |

Already set: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `APP_URL`, `APP_SECRET`, `CRON_SECRET`, `SENDER_EMAIL`, `ANTHROPIC_MODEL`.

Redeploy after adding variables (Deployments → ⋯ → Redeploy).

## 4. DNS for zydoo.ai (GoDaddy)

| Type | Host | Value |
|---|---|---|
| CNAME | `agent` | `eb8a5807c40036e1.vercel-dns-017.com` (dashboard + unsubscribe page at agent.zydoo.ai) |
| TXT | `@` | `v=spf1 include:_spf.google.com ~all` (merge with any existing SPF record; only one allowed) |
| TXT | `google._domainkey` | Generate in Google Admin → Apps → Google Workspace → Gmail → **Authenticate email**, then click **Start authentication** |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:sales@zydoo.ai` (move to `p=quarantine` after 4 weeks of clean reports) |

Then register zydoo.ai at https://postmaster.google.com to watch spam rate and reputation.

## 5. Scheduler

Ask Claude to run `supabase/migrations/0003_schedule_jobs.sql` with your Vercel URL and the `CRON_SECRET`. It calls the two agents every 15 minutes.

## 6. First run checklist

- [ ] Sign in at `https://agent.zydoo.ai/login` as sales@zydoo.ai (Settings → add your personal Gmail).
- [ ] Settings → **Connect sales@zydoo.ai**.
- [ ] Settings → add your **business address**, check the product brief and brand rules.
- [ ] Prospects → import CSV (source + consent).
- [ ] Test: import one row with your own Gmail, start the agent, approve the draft, reply to it, approve the AI's answer, click unsubscribe.
- [ ] Overview → **Start agent**.

## Cost guide (400 contacts)

- Claude API: roughly 1,200 outreach drafts + replies ≈ a few US dollars.
- Vercel Hobby, Supabase Free, Gmail: no extra cost at this volume.
