# FollowUp — Design Spec

Date: 2026-12-30 · Source: `requirement.txt` + clarification Q&A

## 1. Product summary

FollowUp is a web app where people create shared tasks with friends, split each
task into per-person parts, tick off their own part, and chase each other for
updates through a per-task chat where `@username` turns a message into a
tracked follow-up.

## 2. Requirements (from `requirement.txt`)

| # | Requirement | How it is met |
|---|---|---|
| R1 | Users create accounts | Email + password sign-up / log-in (Better Auth), unique `username` used for @mentions |
| R2 | Users create tasks | Task: title, description, due date, priority. Creator becomes **owner** |
| R3 | Add friends to a task | Friend requests (send / accept / decline / remove). Owner adds **accepted friends** as task members |
| R4 | Assign the task to who should complete it | Owner assigns a **part** to a member (one part per member per task: optional description, due date, priority) |
| R5 | Mark your part done / not done | Only the part's assignee toggles it. Task is DONE when it has ≥1 part and all parts are done |
| R6 | Follow-ups via tagged chat per task | Real-time chat per task. `@username` of a task member creates a **follow-up** for that person, which resolves when they reply in that task or click "Mark answered". Every member reads the full chat history |

## 3. Decisions from clarification

| Topic | Decision |
|---|---|
| Stack | Next.js (App Router, TypeScript) full-stack, Prisma + PostgreSQL, Socket.IO, Tailwind + shadcn/ui |
| Auth | Email + password. Library: **Better Auth** (email/password + `username` plugin, DB sessions). Chosen over Auth.js because Auth.js is now in maintenance mode, and because Better Auth's DB sessions can be checked straight from the Socket.IO handshake cookie |
| Friends | Friend-request model; only accepted friends can be added to tasks |
| Parts | Per-assignee parts with done/not-done |
| Chat | Real-time over WebSockets (Socket.IO), served by the same Node process as Next.js |
| Permissions | **Owner**: edit/delete task, add/remove members, assign/edit/remove parts. **Member**: read task, chat, mention, upload attachments, toggle *own* part, leave task. Non-members get 404 for everything about the task |
| v1 extras | In-app notifications (bell, real-time) · due dates & priority with overdue highlighting, filters, sorting · attachments (task-level and in chat) · activity log timeline |
| Not in v1 | Email notifications, OAuth, typing indicators, emoji reactions, recurring tasks, invite-by-email for non-users |
| Design | Clean and minimal (Linear/Todoist style), light and dark themes, responsive down to 360 px |
| Hosting | Cloud. A single Docker container (Next.js + Socket.IO custom server) on **Railway** (WebSockets supported) + Railway Postgres + **Cloudflare R2** for attachments. Vercel is not used because its serverless functions can't hold open WebSocket connections. Local dev uses docker-compose with Postgres + MinIO |

## 4. Domain model

- **User**: id, email (unique), username (unique, `^[a-z0-9_]{3,20}$`, stored lowercase), name, timestamps. Auth tables are managed by Better Auth.
- **Friendship**: requesterId, addresseeId, status `PENDING | ACCEPTED`. At most one row per unordered pair. Declining deletes the row.
- **Task**: id, title (1–120 chars), description (≤5000), dueAt (nullable timestamptz), priority `LOW | MEDIUM | HIGH` (default MEDIUM), ownerId, timestamps.
- **TaskMember**: (taskId, userId) unique, role `OWNER | MEMBER`.
- **TaskPart**: taskId, assigneeId, description (≤1000, optional), dueAt?, priority?, done, doneAt. Unique (taskId, assigneeId).
- **Message**: taskId, authorId, body (1–4000 chars after trimming), createdAt.
- **Mention** (= follow-up): messageId, taskId, mentionedUserId, requesterId, resolvedAt?. Unique (messageId, mentionedUserId).
- **Attachment**: taskId, messageId?, uploaderId, storageKey, filename, mime, size (≤10 MiB), status `PENDING | READY`.
- **ActivityEvent**: taskId, actorId, type, data (JSON), createdAt.
- **Notification**: userId, type, taskId?, actorId?, data (JSON), readAt?, dedupeKey? (unique).

Derived task status: `NO_PARTS | OPEN | DONE | OVERDUE`. `OVERDUE` = not DONE and `dueAt < now`. A due date chosen in the UI is sent as the **end of that day in the user's local timezone**, so a task due "today" never shows as overdue during that day.

## 5. Screens

- `/signup`, `/login`
- `/` Dashboard: task list with tabs (All · Assigned to me · Created by me), filters (status, priority) and sorting (due date, priority, recently updated). Overdue tasks are highlighted.
- `/tasks/new`
- `/tasks/[taskId]`: header (title, status, due, priority), **Parts** (checkbox per assignee), **Members**, **Attachments**, **Activity** tab; **Chat** panel on the right (a tab on mobile)
- `/follow-ups`: "Waiting on me" / "I'm waiting on", open and resolved
- `/friends`: search by username or exact email, incoming and outgoing requests, friend list
- `/notifications`, plus a bell with unread count in the top bar
- `/settings`: name, username, theme
