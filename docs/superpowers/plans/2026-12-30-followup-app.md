# FollowUp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build FollowUp, a web app for shared tasks with friends: per-person parts, completion tracking, and a real-time per-task chat where @mentions become tracked follow-ups.

**Architecture:** One Next.js App Router app, started by a custom Node server (`server.ts`) that also hosts Socket.IO and a due-date reminder interval. Business rules live in plain TypeScript services (`src/server/services/*`). Each service takes the acting user's id, enforces permissions and writes through Prisma. Server actions and route handlers are thin wrappers around the services. Services push real-time events through `src/server/realtime/emit.ts`, which is a no-op when Socket.IO isn't attached (as in unit tests).

**Tech Stack:** Node 22, TypeScript (strict), Next.js (latest stable), React, Tailwind CSS + shadcn/ui + lucide-react + next-themes, Prisma + PostgreSQL 16, Better Auth (email/password + `username` plugin), Socket.IO 4, zod, @aws-sdk/client-s3 + s3-request-presigner (R2 / MinIO), Vitest, Playwright, Docker.

**Spec:** `docs/superpowers/specs/2026-12-30-followup-design.md`

## Global Constraints

- Node 22, TypeScript `strict: true`, ESM. Package manager: npm.
- Use the current stable major versions. Where Next.js/Prisma conventions changed between majors (e.g. `proxy.ts` vs `middleware.ts`, Prisma driver adapters), follow the installed version's docs.
- Every service function's first parameter is `actorId: string`, apart from pure helpers and the jobs.
- A non-member asking for any task, part, message, attachment or activity gets `AppError('NOT_FOUND')`, never `FORBIDDEN`. Members doing an owner-only action get `FORBIDDEN`.
- Limits: title 1–120 chars; task description ≤ 5000; part description ≤ 1000; message body 1–4000 after trim; attachment ≤ 10 MiB (10 485 760 bytes); username `^[a-z0-9_]{3,20}$` stored lowercase; password ≥ 8 chars.
- Priority enum: `LOW | MEDIUM | HIGH`, default `MEDIUM`.
- Messages page size: 50.
- Attachments are always served with `Content-Disposition: attachment` through short-lived (5 min) presigned GET URLs.
- Secrets only come from env vars: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. List each one in `.env.example`.
- UI is clean and minimal, has light and dark themes, and has no horizontal scroll at 360 px wide.

## Review Focus

1. **Guessed IDs** (non-member opens `/tasks/<id>`, calls the messages API, or asks for an attachment download URL) → a 404 that reveals nothing. Tests: Task 4 `access.test.ts`, Task 10 `attachments.test.ts`.
2. **Member removed while chat is open** → their sockets leave `task:<id>` immediately and they stop receiving `message:new`; reloading gives 404. Test: Task 7 `socket.test.ts › removed member stops receiving`.
3. **Mention text edge cases**: `email a@b.com`, `@Bob,`, `@bob @bob`, `@notamember`, `@self` → only distinct member usernames other than the author's own, matched case-insensitively. Test: Task 8 `mentions.test.ts`.
4. **Client lies about attachment size** (asks for 1 KB, uploads 50 MB) → `confirmUpload` checks the real object size with HEAD, deletes it and throws `VALIDATION`. Test: Task 10 `attachments.test.ts › rejects oversized object on confirm`.
5. **Due "today"** → not overdue at any moment of that local day; overdue one millisecond after `dueAt`. Test: Task 4 `task-status.test.ts`.

---

## File Structure

```
server.ts                          custom server: Next handler + Socket.IO + reminder interval
docker-compose.yml                 postgres:16 + minio (dev/test)
Dockerfile, .env.example, .github/workflows/ci.yml
prisma/schema.prisma
src/
  auth.ts                          Better Auth server instance
  lib/auth-client.ts               Better Auth React client
  proxy.ts                         redirect signed-out users to /login
  lib/db.ts                        PrismaClient singleton  (export const db)
  lib/session.ts                   requireUserId(), getUserIdFromHeaders()
  lib/validation.ts                zod schemas shared by UI and services
  lib/task-status.ts               deriveTaskStatus()   (pure)
  lib/mentions.ts                  parseMentions()      (pure)
  lib/due-date.ts                  endOfLocalDay()      (pure, client side)
  server/errors.ts                 AppError, toActionResult()
  server/realtime/emit.ts          setIo(), emitToTask(), emitToUser(), removeUserFromTaskRoom()
  server/realtime/attach.ts        attachSocketServer(httpServer)
  server/storage.ts                S3 wrapper
  server/jobs/due-reminders.ts     runDueReminders(now)
  server/services/
    users.ts friends.ts access.ts tasks.ts members.ts parts.ts
    activity.ts chat.ts followups.ts notifications.ts attachments.ts
  app/(auth)/login/page.tsx  app/(auth)/signup/page.tsx
  app/(app)/layout.tsx             top bar: nav, bell, theme toggle, user menu
  app/(app)/page.tsx               dashboard
  app/(app)/tasks/new/page.tsx
  app/(app)/tasks/[taskId]/page.tsx + actions.ts
  app/(app)/friends/page.tsx + actions.ts
  app/(app)/follow-ups/page.tsx + actions.ts
  app/(app)/notifications/page.tsx + actions.ts
  app/(app)/settings/page.tsx + actions.ts
  app/api/auth/[...all]/route.ts
  app/api/tasks/[taskId]/messages/route.ts        GET ?cursor=
  app/api/attachments/route.ts                    POST requestUpload
  app/api/attachments/[id]/confirm/route.ts       POST
  app/api/attachments/[id]/download/route.ts      GET → 302 to presigned URL
  components/task/*  components/chat/*  components/notifications/*  components/ui/* (shadcn)
  hooks/useSocket.ts  hooks/useTaskChannel.ts
tests/
  helpers/db.ts                    resetDb()
  helpers/factories.ts             makeUser(), makeFriends(), makeTask()
  lib/*.test.ts  services/*.test.ts  realtime/socket.test.ts
e2e/happy-path.spec.ts
```

Shared types (defined in `src/server/services/types.ts`, used everywhere):

```ts
type PublicUser   = { id: string; username: string; name: string };
type Priority     = 'LOW' | 'MEDIUM' | 'HIGH';
type TaskStatus   = 'NO_PARTS' | 'OPEN' | 'DONE' | 'OVERDUE';
type TaskSummary  = { id; title; priority; dueAt: Date|null; status: TaskStatus; owner: PublicUser;
                      partsDone: number; partsTotal: number; myPart: { id; done: boolean } | null; updatedAt: Date };
type PartDTO      = { id; assignee: PublicUser; description: string|null; dueAt: Date|null;
                      priority: Priority|null; done: boolean; doneAt: Date|null };
type TaskDetail   = TaskSummary & { description: string|null; members: (PublicUser & { role: 'OWNER'|'MEMBER' })[];
                      parts: PartDTO[]; viewerRole: 'OWNER'|'MEMBER' };
type MessageDTO   = { id; taskId; author: PublicUser; body: string; createdAt: Date;
                      mentions: PublicUser[]; attachments: AttachmentDTO[] };
type AttachmentDTO= { id; filename; mime; size: number; uploader: PublicUser; createdAt: Date; messageId: string|null };
type FollowUpDTO  = { id; taskId; taskTitle; message: MessageDTO; requester: PublicUser; mentioned: PublicUser; resolvedAt: Date|null };
type NotificationType = 'FRIEND_REQUEST'|'FRIEND_ACCEPTED'|'ADDED_TO_TASK'|'PART_ASSIGNED'|'PART_COMPLETED'|'MENTION'|'DUE_SOON';
type ActivityType = 'TASK_CREATED'|'TASK_UPDATED'|'MEMBER_ADDED'|'MEMBER_REMOVED'|'PART_ASSIGNED'|'PART_UPDATED'
                  | 'PART_REMOVED'|'PART_DONE'|'PART_REOPENED'|'ATTACHMENT_ADDED';
```

Socket.IO protocol (rooms `task:<taskId>`, `user:<userId>`):

| Direction | Event | Payload |
|---|---|---|
| C→S | `task:join` | `{ taskId }`, ack `{ ok: true } \| { ok: false, error: 'NOT_FOUND' }` |
| C→S | `task:leave` | `{ taskId }` |
| S→C | `message:new` | `MessageDTO` |
| S→C | `task:changed` | `{ taskId }`; the client calls `router.refresh()` |
| S→C | `notification:new` | `{ id, type, unreadCount }` |
| S→C | `task:removed` | `{ taskId }`; the client redirects to `/` with a toast |

---

### Task 1: Project scaffold, dev infrastructure, test harness

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `server.ts`, `docker-compose.yml`, `.env.example`, `.gitignore`, `vitest.config.ts`, `tests/smoke.test.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `components.json`

**Interfaces:**
- Produces: `npm run dev` (runs `tsx watch server.ts`), `npm test` (vitest, `fileParallelism: false`, env from `.env.test`), `npm run db:up` (`docker compose up -d`), `npm run typecheck`, `npm run lint`.

- [ ] **Step 1:** `git init`. Scaffold with `create-next-app` (TypeScript, App Router, `src/`, Tailwind, ESLint) into the existing folder, keeping `requirement.txt` and `docs/`. Run `shadcn init` and add `button input textarea label card dialog dropdown-menu badge tabs checkbox avatar select sonner popover command separator skeleton tooltip`. Add `next-themes` and `lucide-react`.
- [ ] **Step 2:** `docker-compose.yml`: `postgres:16` on 5432 (creates databases `followup` and `followup_test` with an init script) and `minio` on 9000/9001 with a `followup` bucket (created by an `mc` one-shot service).
- [ ] **Step 3:** `server.ts` creates a `node:http` server, sends every request to Next's `getRequestHandler()`, and listens on `PORT` (default 3000). Socket.IO and jobs are attached in later tasks.
- [ ] **Step 4:** Write `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`. Run `npm test`. Expected: 1 passed.
- [ ] **Step 5:** Run `npm run db:up && npm run dev` and open `http://localhost:3000`. Expected: the page renders and the theme toggle switches light/dark.
- [ ] **Step 6:** Commit `chore: scaffold Next.js app with custom server, docker-compose, vitest`.

### Task 2: Database schema and test helpers

**Files:**
- Create: `prisma/schema.prisma`, `src/lib/db.ts`, `tests/helpers/db.ts`, `tests/helpers/factories.ts`, `tests/global-setup.ts`, `tests/schema.test.ts`, `src/server/errors.ts`, `src/server/services/types.ts`

**Interfaces:**
- Produces: the models in spec §4 with the exact field names given there. Better Auth's `user`, `session`, `account`, `verification` tables come from `npx @better-auth/cli generate` (run in Task 3), so put a placeholder `User` model here with `id, email @unique, username @unique, name, createdAt, updatedAt` that Task 3's generator extends. Use `onDelete: Cascade` from Task to its members, parts, messages, mentions, attachments and activity.
- `class AppError extends Error { constructor(public code: 'NOT_FOUND'|'FORBIDDEN'|'VALIDATION'|'CONFLICT', message?: string) }`
- `toActionResult<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; code; message }>`
- `resetDb(): Promise<void>` truncates every table with `RESTART IDENTITY CASCADE`.
- `makeUser(o?: Partial<{username; name; email}>): Promise<PublicUser>`, `makeFriends(a: string, b: string)`, `makeTask(ownerId, o?)`.
- `tests/global-setup.ts` runs `prisma migrate reset --force` against `followup_test` once.

- [ ] **Step 1: Write the failing test** `tests/schema.test.ts`:
  - `rejects two parts for the same assignee on one task` → second `db.taskPart.create` rejects with Prisma code `P2002`.
  - `deleting a task cascades` → after `db.task.delete`, counts of `taskMember`, `taskPart`, `message` for that task are 0.
- [ ] **Step 2:** Run `npm test tests/schema.test.ts`. Expected: FAIL (no Prisma client / models).
- [ ] **Step 3:** Write the schema, run `npx prisma migrate dev --name init`, and implement `db.ts` (globalThis singleton), the helpers and `errors.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): prisma schema, test db helpers, AppError`.

### Task 3: Authentication (sign-up, log-in, route protection)

**Files:**
- Create: `src/auth.ts`, `src/lib/auth-client.ts`, `src/app/api/auth/[...all]/route.ts`, `src/proxy.ts`, `src/lib/session.ts`, `src/lib/validation.ts`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/server/services/users.ts`, `tests/services/users.test.ts`
- Modify: `prisma/schema.prisma` (add the generated Better Auth tables and the `username` plugin fields)

**Interfaces:**
- Consumes: `db`, `AppError`.
- Produces:
  - `auth` (Better Auth: `emailAndPassword: { enabled: true, minPasswordLength: 8 }`, plugin `username()`, Prisma adapter, cookie sessions).
  - `requireUserId(): Promise<string>` reads the session from `headers()`. In server actions it throws `AppError('NOT_FOUND')` when there's no session; pages call `redirect('/login')` instead.
  - `getUserIdFromHeaders(h: Headers): Promise<string | null>` (used by the Socket.IO handshake in Task 7).
  - `signUpSchema` (zod: email, username regex, name 1–60, password ≥ 8).
  - `getPublicUser(id): Promise<PublicUser>`, `updateProfile(actorId, { name?, username? }): Promise<PublicUser>`, `searchUsers(actorId, q: string): Promise<PublicUser[]>` (exact email match OR username prefix, case-insensitive; excludes the actor; max 10).

- [ ] **Step 1: Write the failing tests** `tests/services/users.test.ts`:
  - `signUpEmail stores lowercase username` → `auth.api.signUpEmail({ body: { email, password: 'password123', name: 'Ann', username: 'Ann_1' } })`, then the DB username equals `'ann_1'`.
  - `duplicate email is rejected`.
  - `searchUsers matches username prefix and exact email only` → `searchUsers(a, 'bo')` returns bob; `searchUsers(a, 'bob@x')` returns []; `searchUsers(a, 'bob@x.com')` returns bob; it never returns `a` itself.
  - `updateProfile rejects taken username with CONFLICT`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. `proxy.ts` lets `/login`, `/signup`, `/api/auth/*` and static assets through and redirects other signed-out requests to `/login?next=<path>`. The login and signup pages use shadcn `Card` forms with inline zod errors and call `authClient.signUp.email` / `authClient.signIn.email`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Manual check: sign up → lands on `/`; log out → `/` redirects to `/login`.
- [ ] **Step 5:** Commit `feat(auth): email/password auth with usernames`.

### Task 4: Tasks, access control, status, activity

**Files:**
- Create: `src/lib/task-status.ts`, `src/server/services/access.ts`, `src/server/services/tasks.ts`, `src/server/services/activity.ts`, `tests/lib/task-status.test.ts`, `tests/services/access.test.ts`, `tests/services/tasks.test.ts`

**Interfaces:**
- Produces:
  - `deriveTaskStatus(parts: { done: boolean }[], dueAt: Date | null, now: Date): TaskStatus`. Zero parts → `NO_PARTS` (or `OVERDUE` if past due); all done → `DONE`; otherwise `OVERDUE` if `dueAt < now`, else `OPEN`.
  - `requireMember(actorId, taskId): Promise<{ role: 'OWNER'|'MEMBER' }>` (NOT_FOUND if not a member) and `requireOwner(actorId, taskId)` (NOT_FOUND for non-members, FORBIDDEN for members).
  - `logActivity(tx: Prisma.TransactionClient, e: { taskId; actorId; type: ActivityType; data?: object }): Promise<void>` and `listActivity(actorId, taskId): Promise<{ id; type; actor: PublicUser; data; createdAt }[]>`, newest first.
  - `createTask(actorId, input: TaskInput): Promise<{ id: string }>` creates the task, an OWNER membership and a `TASK_CREATED` event in one transaction.
  - `updateTask(actorId, taskId, patch: Partial<TaskInput>)` (owner only, logs `TASK_UPDATED` with changed field names, emits `task:changed`). `deleteTask(actorId, taskId)` (owner only).
  - `getTaskDetail(actorId, taskId, now = new Date()): Promise<TaskDetail>`.
  - `listMyTasks(actorId, f: { scope: 'all'|'assigned'|'owned'; status?: TaskStatus; priority?: Priority; sort: 'due'|'priority'|'updated' }, now = new Date()): Promise<TaskSummary[]>`. `assigned` = I have a part. `due` sort puts nulls last. `priority` sort is HIGH→LOW, then by due date.
  - `TaskInput = { title: string; description?: string|null; dueAt?: Date|null; priority?: Priority }` validated by `taskInputSchema`.

- [ ] **Step 1: Write the failing tests.**
  - `task-status.test.ts`: `deriveTaskStatus([], null, now) === 'NO_PARTS'`; `([{done:true},{done:false}], null) === 'OPEN'`; `([{done:true}], past) === 'DONE'`; `([{done:false}], dueAt = now) === 'OPEN'`; `([{done:false}], dueAt = now - 1ms) === 'OVERDUE'`.
  - `access.test.ts`: a stranger calling `getTaskDetail`, `updateTask`, `listActivity` gets `NOT_FOUND`; a member calling `updateTask` or `deleteTask` gets `FORBIDDEN`.
  - `tasks.test.ts`: `createTask` makes the creator OWNER and logs `TASK_CREATED`; title `''` and a 121-char title → `VALIDATION`; `listMyTasks` scopes (owned vs assigned) and `sort: 'due'` puts nulls last; filtering `status: 'OVERDUE'` returns only overdue tasks.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the signatures above. `emitToTask` doesn't exist until Task 7, so call it through `src/server/realtime/emit.ts`, created here as no-op stubs with the final signatures: `emitToTask(taskId: string, event: string, payload: unknown): void`, `emitToUser(userId, event, payload): void`, `removeUserFromTaskRoom(userId, taskId): void`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(tasks): task service, access control, derived status, activity log`.

### Task 5: Friends, members, parts

**Files:**
- Create: `src/server/services/friends.ts`, `src/server/services/members.ts`, `src/server/services/parts.ts`, `tests/services/friends.test.ts`, `tests/services/members.test.ts`, `tests/services/parts.test.ts`
- Create a stub: `src/server/services/notifications.ts` with `notify(input: NotifyInput): Promise<void>` as a no-op (implemented in Task 9). `NotifyInput = { userId; type: NotificationType; taskId?; actorId?; data?: object; dedupeKey?: string }`.

**Interfaces:**
- Produces:
  - `sendFriendRequest(actorId, targetUserId): Promise<{ status: 'PENDING'|'ACCEPTED' }>`. Self → VALIDATION. Already friends or already requested → CONFLICT. A pending request in the other direction gets accepted instead (returns `ACCEPTED`). Notifies `FRIEND_REQUEST` / `FRIEND_ACCEPTED`.
  - `respondFriendRequest(actorId, requestId, accept: boolean)`. Only the addressee may respond; declining deletes the row.
  - `cancelFriendRequest(actorId, requestId)`, `removeFriend(actorId, friendId)`, `listFriends(actorId): Promise<PublicUser[]>`, `listFriendRequests(actorId): Promise<{ incoming: {id; from: PublicUser}[]; outgoing: {id; to: PublicUser}[] }>`, `areFriends(a, b): Promise<boolean>`.
  - `addMember(actorId, taskId, userId)`: owner only; `userId` must be the owner's accepted friend (VALIDATION otherwise); already a member → CONFLICT. Logs `MEMBER_ADDED`, notifies `ADDED_TO_TASK`, emits `task:changed`.
  - `removeMember(actorId, taskId, userId)`: the owner removes anyone except themselves (VALIDATION), or a member removes themselves (leaving). Deletes that user's part and open mentions in the task, logs `MEMBER_REMOVED`, calls `removeUserFromTaskRoom`, emits `task:removed` to the user and `task:changed` to the task.
  - `assignPart(actorId, taskId, input: { assigneeId; description?; dueAt?; priority? }): Promise<PartDTO>`: owner only; the assignee must be a member (the owner can assign to themselves); creates the part, or updates it if one exists. Logs `PART_ASSIGNED`/`PART_UPDATED`. Notifies `PART_ASSIGNED` unless the assignee is the actor.
  - `removePart(actorId, partId)`: owner only. Logs `PART_REMOVED`.
  - `setPartDone(actorId, partId, done: boolean): Promise<PartDTO>`: only the assignee (others: member → FORBIDDEN, non-member → NOT_FOUND). Sets or clears `doneAt`, logs `PART_DONE`/`PART_REOPENED`, notifies the owner `PART_COMPLETED` when done and the actor isn't the owner, emits `task:changed`.

- [ ] **Step 1: Write the failing tests.**
  - friends: request then accept → `areFriends` is true for both directions; crossing requests (A→B pending, then B→A) → one ACCEPTED row; self request → VALIDATION; duplicate → CONFLICT; a non-addressee responding → NOT_FOUND.
  - members: owner adds a non-friend → VALIDATION; a member adds someone → FORBIDDEN; removing a member deletes their part; a member leaving works; the owner leaving → VALIDATION; unfriending later doesn't remove task membership.
  - parts: two parts done → task status `DONE`; owner toggling the assignee's part → FORBIDDEN; reopening clears `doneAt`; assigning to a non-member → VALIDATION; re-assigning the same member updates and doesn't duplicate.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Put each mutation, its `logActivity` and its notification writes in one `db.$transaction`. Emit only after the transaction commits.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: friends, task members and per-assignee parts`.

### Task 6: App shell and task UI

**Files:**
- Create: `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx`, `src/app/(app)/tasks/new/page.tsx`, `src/app/(app)/tasks/[taskId]/page.tsx`, `src/app/(app)/tasks/[taskId]/actions.ts`, `src/app/(app)/friends/page.tsx`, `src/app/(app)/friends/actions.ts`, `src/app/(app)/settings/page.tsx`, `src/app/(app)/settings/actions.ts`, `src/lib/due-date.ts`, `tests/lib/due-date.test.ts`, `src/components/task/{TaskList,TaskFilters,TaskHeader,TaskForm,PartsList,AssignPartDialog,MembersPanel,ActivityTimeline,StatusBadge,PriorityBadge}.tsx`, `src/components/UserAvatar.tsx`

**Interfaces:**
- Consumes: every service from Tasks 3–5.
- Produces: `endOfLocalDay(yyyyMmDd: string): Date` (the local 23:59:59.999 of that date). Each server action returns `toActionResult(...)` and calls `revalidatePath`. The task page has a `chat` slot (`<aside>`; a "Chat" tab under 768 px) for Task 8 to fill.

- [ ] **Step 1: Write the failing test** `due-date.test.ts`: with `process.env.TZ = 'Asia/Kolkata'`, `endOfLocalDay('2026-12-30').toISOString() === '2026-12-30T18:29:59.999Z'`.
- [ ] **Step 2:** Run it. Expected: FAIL. Implement it. Run again. Expected: PASS.
- [ ] **Step 3: Build the screens** from spec §5:
  - The dashboard reads tabs, filters and sort from URL search params. Each row shows status and priority badges, the due date in red when overdue, an `x/y parts` progress bar and a "Your part" chip. Empty state: "No tasks yet. Create one".
  - The task page shows the header (owner sees Edit/Delete), Parts (checkbox enabled only on your own part; the owner gets an "Assign part" dialog listing members without a part), Members (owner gets "Add friend" from a picker of friends who aren't members yet, and Remove; members get "Leave task") and an Activity tab.
  - Friends page: a debounced search box (`searchUsers`) with Add buttons, incoming requests with Accept/Decline, outgoing requests with Cancel, and the friend list with Remove.
  - Settings: name, username and theme.
  - Every mutation shows a sonner toast on error, using the `message` from `toActionResult`.
- [ ] **Step 4: Manual check** with two browser profiles (users A and B): A friends B, creates a task, adds B, assigns parts to A and B; B ticks their part; A reloads and sees 1/2 plus an Activity entry. Check the layout at 360 px wide.
- [ ] **Step 5:** Run `npm run typecheck && npm run lint && npm test`. Expected: all green. Commit `feat(ui): dashboard, task page, friends and settings`.

### Task 7: Real-time server (Socket.IO)

**Files:**
- Create: `src/server/realtime/attach.ts`, `src/hooks/useSocket.ts`, `src/hooks/useTaskChannel.ts`, `tests/realtime/socket.test.ts`
- Modify: `src/server/realtime/emit.ts` (replace the stubs), `server.ts` (call `attachSocketServer`)

**Interfaces:**
- Consumes: `getUserIdFromHeaders`, `requireMember`.
- Produces:
  - `attachSocketServer(http: Server): IOServer`. The `io.use` middleware rejects a handshake without a valid Better Auth session cookie (`connect_error` with message `'UNAUTHORIZED'`). On connect the socket joins `user:<id>`. `task:join` runs `requireMember` and acks `{ok:false, error:'NOT_FOUND'}` for non-members.
  - `setIo(io)`. `emitToTask(taskId, event, payload)` → `io.to('task:'+taskId).emit(...)`. `emitToUser`. `removeUserFromTaskRoom(userId, taskId)` → `io.in('user:'+userId).socketsLeave('task:'+taskId)`.
  - `useSocket(): Socket | null` (one shared connection per tab, `withCredentials`). `useTaskChannel(taskId, handlers: { onMessage?(m: MessageDTO); onChanged?(); onRemoved?() })` joins on mount, leaves on unmount and rejoins after reconnect.
  - The task page uses `useTaskChannel` with `onChanged: router.refresh`.

- [ ] **Step 1: Write the failing tests** `socket.test.ts`. Start `server.ts`'s HTTP server plus `attachSocketServer` on a random port. Get session cookies from `auth.api.signInEmail({ asResponse: true })`.
  - `rejects connection without session` → `connect_error.message === 'UNAUTHORIZED'`.
  - `non-member cannot join task` → ack `{ ok: false, error: 'NOT_FOUND' }`.
  - `member receives task:changed after setPartDone`.
  - `removed member stops receiving` → B joins; A runs `removeMember(A, task, B)`; B receives `task:removed`; a later `emitToTask(task, 'message:new', …)` doesn't reach B within 300 ms.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS. Manual check: with two browsers on the same task, ticking a part in one updates the other without a reload.
- [ ] **Step 5:** Commit `feat(realtime): socket.io server with session auth and task rooms`.

### Task 8: Chat, mentions and follow-ups

**Files:**
- Create: `src/lib/mentions.ts`, `src/server/services/chat.ts`, `src/server/services/followups.ts`, `src/app/api/tasks/[taskId]/messages/route.ts`, `src/app/(app)/follow-ups/page.tsx`, `src/app/(app)/follow-ups/actions.ts`, `src/components/chat/{ChatPanel,MessageList,MessageItem,Composer,MentionPicker}.tsx`, `tests/lib/mentions.test.ts`, `tests/services/chat.test.ts`, `tests/services/followups.test.ts`

**Interfaces:**
- Consumes: `requireMember`, `notify`, `emitToTask`.
- Produces:
  - `parseMentions(body: string, members: { id: string; username: string }[], authorId: string): string[]` returns user ids. Pattern: `/(^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_]{3,20})/g`, case-insensitive match against members, author excluded, deduplicated, in order of first appearance.
  - `postMessage(actorId, taskId, input: { body: string; attachmentIds?: string[] }): Promise<MessageDTO>`. In one transaction: validate the body (1–4000 after trim, or an empty body when attachments are present); create the Message; create a Mention per parsed user (with requesterId = actor); set `resolvedAt = now` on the actor's own open mentions in this task; link the attachments (they must be the actor's READY attachments in this task with `messageId` null, otherwise VALIDATION). After commit: `emitToTask('message:new')` and a `MENTION` notification to each mentioned user.
  - `listMessages(actorId, taskId, opts: { cursor?: string; limit?: number }): Promise<{ messages: MessageDTO[]; nextCursor: string | null }>`. Pages walk from newest to oldest; each page is returned in ascending order; `nextCursor` is the id of the oldest message in the page, or null if nothing older exists. `limit` defaults to 50, max 100.
  - `listFollowUps(actorId, f: { direction: 'received' | 'sent'; status: 'open' | 'resolved' }): Promise<FollowUpDTO[]>`, newest first, only for tasks where the actor is still a member.
  - `resolveFollowUp(actorId, mentionId)`: only the mentioned user or the requester; others → NOT_FOUND.
  - The route `GET /api/tasks/:taskId/messages?cursor=` wraps `listMessages` and maps AppError codes to 404/403/400.

- [ ] **Step 1: Write the failing tests.**
  - `mentions.test.ts` (members `bob`, `carol`; author `ann`): `'hi @Bob, done?'` → [bob]; `'mail a@bob.com'` → []; `'@bob @bob @carol'` → [bob, carol]; `'@dave'` → []; `'@ann'` with author ann → []; `'(@carol)'` → [carol].
  - `chat.test.ts`: a non-member posting → NOT_FOUND; a whitespace-only body → VALIDATION; a 4001-char body → VALIDATION; with 120 messages, page 1 has 50 ascending messages ending at the newest and page 3 has 20 with `nextCursor === null`; mentioning bob creates a Mention and calls `notify` with type `MENTION` (spy).
  - `followups.test.ts`: ann mentions bob → bob's `received/open` has 1 and ann's `sent/open` has 1; bob posts any message in that task → both move to `resolved`; carol calling `resolveFollowUp` → NOT_FOUND; after bob is removed from the task, the follow-up no longer appears in bob's lists.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement the services, then the UI.**
  - `ChatPanel` loads the first page server-side, adds `message:new` events through `useTaskChannel` (deduplicated by id so the sender's own optimistic message doesn't show twice), and loads older pages when scrolled to the top.
  - The composer is a textarea: Enter sends, Shift+Enter adds a newline. Typing `@` opens `MentionPicker` (a shadcn `Command` filtered to task members).
  - Mentions render as highlighted chips, and a mention of the viewer is emphasised.
  - Each message carrying an open follow-up for the viewer gets a "Mark answered" button.
  - The `/follow-ups` page has two tabs (Waiting on me / I'm waiting on), each with an Open/Resolved toggle, and each row links to the task.
- [ ] **Step 4:** Run the tests. Expected: PASS. Manual check: in two browsers, `@bob can you send the file?` appears instantly for bob, shows on bob's `/follow-ups`, and resolves when bob replies.
- [ ] **Step 5:** Commit `feat(chat): real-time task chat with @mention follow-ups`.

### Task 9: Notifications and due-date reminders

**Files:**
- Modify: `src/server/services/notifications.ts` (replace the stub), `server.ts` (start the reminder interval)
- Create: `src/server/jobs/due-reminders.ts`, `src/components/notifications/{Bell,NotificationItem}.tsx`, `src/app/(app)/notifications/page.tsx`, `src/app/(app)/notifications/actions.ts`, `tests/services/notifications.test.ts`, `tests/jobs/due-reminders.test.ts`

**Interfaces:**
- Produces:
  - `notify(input: NotifyInput): Promise<void>` skips the write when `dedupeKey` already exists (insert with `ON CONFLICT DO NOTHING` semantics, via `createMany({ skipDuplicates: true })`). After inserting it calls `emitToUser(userId, 'notification:new', { id, type, unreadCount })`.
  - `listNotifications(actorId, opts: { unreadOnly?: boolean; limit?: number }): Promise<NotificationDTO[]>`. `NotificationDTO = { id; type; actor: PublicUser | null; taskId; taskTitle: string | null; data; readAt; createdAt; href: string }`. `href` is `/tasks/<id>` for task types and `/friends` for friend types.
  - `markNotificationsRead(actorId, ids: string[] | 'all'): Promise<number>` and `unreadCount(actorId): Promise<number>`.
  - `runDueReminders(now: Date): Promise<number>` notifies `DUE_SOON` to the assignee of every part that isn't done and has an effective due date (`part.dueAt ?? task.dueAt`) in `(now, now + 24h]`, with `dedupeKey = 'due:' + partId + ':' + effectiveDueAt.toISOString()`. It returns the number of notifications created.
  - `server.ts` runs `runDueReminders(new Date())` at startup and every 15 minutes, logging and swallowing errors.
  - `Bell` in the top bar shows an unread badge (capped at "9+") and a popover with the latest 10 items plus "Mark all read". It updates live on `notification:new`.

- [ ] **Step 1: Write the failing tests.**
  - notifications: `notify` twice with the same dedupeKey → 1 row; `markNotificationsRead('all')` → `unreadCount === 0`; a user can't mark another user's notification (count 0, unchanged).
  - due-reminders: a part due in 2 h → 1 notification; running again → 0; a part due in 30 h → 0; a done part → 0; a part with no `dueAt` whose task is due in 1 h → 1; a part that is already overdue → 0.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the services, the job and the UI.
- [ ] **Step 4:** Run the tests. Expected: PASS. Manual check: B gets a live bell badge when A assigns them a part.
- [ ] **Step 5:** Commit `feat(notifications): in-app notifications and due-soon reminders`.

### Task 10: Attachments

**Files:**
- Create: `src/server/storage.ts`, `src/server/services/attachments.ts`, `src/app/api/attachments/route.ts`, `src/app/api/attachments/[id]/confirm/route.ts`, `src/app/api/attachments/[id]/download/route.ts`, `src/components/task/AttachmentsPanel.tsx`, `src/components/chat/AttachButton.tsx`, `tests/services/attachments.test.ts`

**Interfaces:**
- Produces:
  - `storage`: `presignPut(key: string, mime: string, size: number): Promise<string>` (5 min), `presignGet(key: string, filename: string): Promise<string>` (5 min, `ResponseContentDisposition: attachment; filename*=UTF-8''<encoded>`), `headSize(key): Promise<number | null>`, `remove(key): Promise<void>`. It uses `forcePathStyle: true` so MinIO works.
  - `requestUpload(actorId, taskId, f: { filename: string; mime: string; size: number }): Promise<{ attachmentId: string; uploadUrl: string }>`. Must be a member; `0 < size ≤ 10485760`, else VALIDATION. The filename is stripped to its basename and capped at 200 chars. `storageKey = tasks/<taskId>/<cuid>`. Creates a PENDING row.
  - `confirmUpload(actorId, attachmentId): Promise<AttachmentDTO>`. Only the uploader. Runs `headSize`: a missing object or one larger than 10 MiB → `remove` the object, delete the row and throw VALIDATION. Otherwise it records the real size, marks the row READY, logs `ATTACHMENT_ADDED` and emits `task:changed`.
  - `getDownloadUrl(actorId, attachmentId): Promise<string>` (members only; NOT_FOUND otherwise or when PENDING).
  - `deleteAttachment(actorId, attachmentId)` (the uploader or the task owner).
  - `listAttachments(actorId, taskId): Promise<AttachmentDTO[]>` (READY only).
  - Client flow: POST `/api/attachments` → `fetch(uploadUrl, { method: 'PUT' })` → POST `/confirm`. Task-level uploads go through `AttachmentsPanel`. In chat, `AttachButton` passes the READY ids into `postMessage`'s `attachmentIds`.

- [ ] **Step 1: Write the failing tests** (run against the MinIO from docker-compose):
  - A non-member calling `requestUpload` or `getDownloadUrl` → NOT_FOUND.
  - `size: 10485761` → VALIDATION.
  - `rejects oversized object on confirm`: request with size 1024, PUT 11 MiB to the presigned URL, `confirmUpload` → VALIDATION; afterwards the row is gone and `headSize` is null.
  - Happy path: PUT 5 bytes, confirm, and the download URL's response has the header `content-disposition` starting with `attachment`.
  - A member who isn't the uploader or owner calling `deleteAttachment` → FORBIDDEN.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The routes map AppError codes to HTTP status (404/403/400/409). Set the MinIO bucket CORS in docker-compose to allow PUT from `http://localhost:3000`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Manual check: upload a PDF in chat, and the other user downloads it.
- [ ] **Step 5:** Commit `feat(attachments): presigned uploads to S3-compatible storage`.

### Task 11: End-to-end happy path

**Files:**
- Create: `playwright.config.ts`, `e2e/happy-path.spec.ts`

**Interfaces:**
- Consumes: the whole app. `webServer` runs `npm run build && npm start` with `.env.test`, and `globalSetup` calls `resetDb()`.

- [ ] **Step 1: Write** `happy-path.spec.ts` with two browser contexts:
  - Ann and Bob sign up; Ann sends a friend request and Bob accepts.
  - Ann creates the task "Plan trip" due tomorrow, adds Bob and assigns parts to Ann ("Book hotel") and Bob ("Book train").
  - Bob's dashboard shows "Plan trip" with "Your part"; Bob ticks his part and Ann's page shows `1/2` without a reload.
  - Ann posts `@bob send tickets?`; Bob's bell shows 1 and `/follow-ups` → "Waiting on me" lists it; Bob replies "sent"; the item moves to Resolved.
  - Ann ticks her part and the status badge reads "Done".
- [ ] **Step 2:** Run `npx playwright test`. Expected: 1 passed. Fix any app bugs it exposes, each with its own commit.
- [ ] **Step 3:** Commit `test(e2e): two-user happy path`.

### Task 12: Production build, CI, and Railway + R2 deployment

**Files:**
- Create: `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `railway.json`, `README.md`
- Modify: `package.json` scripts (`build` = `prisma generate && next build && esbuild server.ts --bundle --platform=node --packages=external --outfile=dist/server.js`; `start` = `prisma migrate deploy && node dist/server.js`)

**Interfaces:**
- Produces: a container listening on `$PORT` with `/api/health` returning `{ ok: true }` (it also checks the DB with `SELECT 1`). CI runs on push and PRs: services postgres + minio → `npm ci`, `typecheck`, `lint`, `test`, `playwright test`.

- [ ] **Step 1:** Write the multi-stage `Dockerfile` (deps → build → runtime on `node:22-slim`, non-root user). Run `docker build -t followup . && docker run --env-file .env -p 3000:3000 followup`. Expected: `curl localhost:3000/api/health` → `{"ok":true}`, and chat works in the browser (proves WebSockets go through the container).
- [ ] **Step 2:** Write `ci.yml` and push to a GitHub repo of your choice. Expected: CI is green.
- [ ] **Step 3:** Deploy, with you supplying the accounts: Railway project → Postgres plugin + service from the repo; Cloudflare R2 bucket with an API token and CORS allowing PUT/GET from the Railway domain; set every env var from `.env.example`. Expected: sign-up, chat and an upload work on the public URL.
- [ ] **Step 4:** `README.md` covers local setup (`npm run db:up`, `cp .env.example .env`, `npx prisma migrate dev`, `npm run dev`), tests and deployment. Commit `chore: docker image, CI and deployment docs`.

---

## Later (not in v1)

Email notifications (Resend), Google sign-in, typing indicators and read receipts, emoji reactions, message edit/delete, recurring tasks, invite-by-email for non-users, a Redis adapter for running Socket.IO on several instances, mobile PWA push notifications.
