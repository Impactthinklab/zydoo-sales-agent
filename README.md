# Zydoo Sales Agent

AI sales agent for Zydoo AI design thinking cards. It writes personalised emails from **sales@zydoo.ai**, sends a 3-step sequence, reads replies, and drafts answers that **you approve** before anything goes out.

| Part | Runs on |
|---|---|
| Dashboard + agent API | Vercel (Next.js 16) |
| Database, login, scheduler | Supabase (Postgres, Auth, pg_cron) |
| Writing + reply triage | Claude API |
| Mailbox | Gmail API (Google Workspace) |

## How it works

1. **Outreach writer & sender** (every 15 min): picks due prospects, has Claude write email 1, 2 or 3, then sends — or queues it for approval if that setting is on.
2. **Reply reader** (every 15 min): reads new inbox messages, matches them to prospects, has Claude classify them (interested, question, not interested, unsubscribe, out of office) and draft a reply. Drafts wait in **Approvals**.
3. **You**: approve, edit or reject drafts; mark purchases and revenue; stop everything with one button.

## Guardrails built in

| Guardrail | Behaviour |
|---|---|
| Kill switch | "Stop all sending" on the Overview page. Agent starts **paused**. |
| Human approval | Replies always need approval. Outreach needs approval by default (toggle in Settings). |
| Daily cap | 25/day default, max 5 per 15-min run so sends spread across the day. |
| Sending window | 9:00–17:00 weekdays in the recipient's time zone. |
| Auto-stop on reply | Any reply cancels the remaining follow-ups for that person. |
| Auto-pause | Pauses itself if 7-day bounce or unsubscribe rate exceeds 5%, and alerts you. |
| Escalation | Pricing, complaints, legal, partnerships, enterprise deals → flagged "Needs you". |
| Do-not-contact list | Unsubscribes, bounces and manual blocks are never emailed again, even if re-imported. |
| Audit log | Every send, approval, setting change and export is recorded. |

## Compliance built in

| Requirement | How it's met |
|---|---|
| Singapore Spam Control Act: `<ADV> ` subject prefix for unsolicited bulk email | Added automatically for contacts imported as "cold"; restored if edited out. |
| Unsubscribe facility | Footer link to a confirmation page, plus reply-"unsubscribe" detection. |
| Gmail/Yahoo one-click unsubscribe (RFC 8058) | `List-Unsubscribe` + `List-Unsubscribe-Post` headers on every email. |
| Sender address | Business address in every footer (set it in Settings). |
| AI disclosure | The assistant says it's Zydoo's AI sales assistant if asked. |
| Consent record | Source and consent status stored per contact. |

See **SETUP.md** for go-live steps.
