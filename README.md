# FollowUp

Shared tasks with friends. Split the work, tick off your own part, and follow up in a per-task chat. Tagging someone with `@username` turns your message into a tracked follow-up.

- **Accounts:** email + password sign-up and log-in, plus a unique `@username`.
- **Friends:** send, accept, decline and remove friend requests. Search by username or exact email.
- **Tasks:** title, description, due date and priority. The creator is the **owner** and adds friends as members.
- **Parts:** the owner gives each member a part (what to do, due date, priority). Only the assignee can tick their part done. A task is **Done** when every part is done, and **Overdue** after its due date.
- **Chat and follow-ups:** a real-time chat per task. `@username` mentions show up in the mentioned person's *Follow-ups* page under "Waiting on me". They resolve when that person replies in the task or clicks "Mark answered".
- **Notifications:** a live bell and a notifications page for friend requests, being added to a task, part assignments and completions, mentions, and parts due within 24 h.
- **Files:** attachments on a task or a chat message (up to 10 MB each), stored in S3-compatible storage.
- **Activity log:** a timeline of who changed what on each task.
- Light and dark themes, and a responsive layout down to 360 px.

Design: `docs/superpowers/specs/2026-12-30-followup-design.md` · Implementation plan: `docs/superpowers/plans/2026-12-30-followup-app.md`

## Tech stack

Next.js 16 (App Router) + React 19 + TypeScript · Tailwind CSS 4 + shadcn/ui · Prisma 7 + PostgreSQL 16 · Better Auth · Socket.IO 4 · S3 API (Cloudflare R2 in production, MinIO locally) · Vitest + Playwright.

A single Node process (`server.ts`) serves Next.js and Socket.IO on the same port, and also runs the due-date reminder job every 15 minutes. Business rules live in `src/server/services/*`. Each service takes the acting user's id and enforces permissions: non-members get *not found* for everything about a task. Server actions and API routes are thin wrappers around the services.

## Local development

Requirements: Node 22 and Docker.

```bash
npm install
cp .env.example .env              # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
npm run db:up                     # Postgres 16 + MinIO via docker compose
npx prisma migrate dev            # create the schema
npm run dev                       # http://localhost:3000
```

MinIO's console is at http://localhost:9001 (minioadmin / minioadmin). The app creates the bucket on startup when `S3_AUTO_CREATE_BUCKET=true`.

## Tests

```bash
npm test             # unit + service tests (Vitest) against the followup_test database
npm run test:e2e     # Playwright: builds the app, runs it on :3100 against followup_test_e2e
npm run typecheck && npm run lint
```

The test setup only ever runs `prisma migrate deploy` and `TRUNCATE`, and refuses any database whose name doesn't contain `_test`.

## Deploying (Railway + Cloudflare R2)

The app needs long-lived WebSocket connections, so it runs as one container rather than on serverless functions. The repo includes a `Dockerfile` and `railway.json`.

1. **Database:** create a Railway project and add the **PostgreSQL** plugin.
2. **Storage:** create a Cloudflare **R2** bucket and an R2 API token with read/write access to it. Set the bucket's **CORS policy** so browsers can upload directly:
   ```json
   [{ "AllowedOrigins": ["https://YOUR-APP.up.railway.app"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["Content-Type"], "MaxAgeSeconds": 3600 }]
   ```
3. **Service:** add a service from this GitHub repo. Railway builds the `Dockerfile` and the container runs `prisma migrate deploy` on start. Set these variables:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `BETTER_AUTH_SECRET` | output of `openssl rand -base64 32` |
   | `BETTER_AUTH_URL` | `https://YOUR-APP.up.railway.app` |
   | `S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
   | `S3_REGION` | `auto` |
   | `S3_BUCKET` | your bucket name |
   | `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | from the R2 token |

4. **Domain:** generate a domain under *Settings → Networking*. Health check: `/api/health`.

Keep `numReplicas` at 1. Running several instances would need a Socket.IO Redis adapter (listed under "Later" in the plan).

CI (`.github/workflows/ci.yml`) runs typecheck, lint, unit tests and the Playwright suite on every push and pull request.
