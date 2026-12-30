// Shared DTO types. Every service returns these shapes; UI imports them as types only.

export type PublicUser = { id: string; username: string; name: string };
export type Priority = "LOW" | "MEDIUM" | "HIGH";
export type TaskRole = "OWNER" | "MEMBER";
export type TaskStatus = "NO_PARTS" | "OPEN" | "DONE" | "OVERDUE";

export type TaskSummary = {
  id: string;
  title: string;
  priority: Priority;
  dueAt: Date | null;
  status: TaskStatus;
  owner: PublicUser;
  partsDone: number;
  partsTotal: number;
  myPart: { id: string; done: boolean } | null;
  updatedAt: Date;
};

export type PartDTO = {
  id: string;
  assignee: PublicUser;
  description: string | null;
  dueAt: Date | null;
  priority: Priority | null;
  done: boolean;
  doneAt: Date | null;
};

export type TaskMemberDTO = PublicUser & { role: TaskRole };

export type TaskDetail = TaskSummary & {
  description: string | null;
  members: TaskMemberDTO[];
  parts: PartDTO[];
  viewerRole: TaskRole;
  createdAt: Date;
};

export type AttachmentDTO = {
  id: string;
  filename: string;
  mime: string;
  size: number;
  uploader: PublicUser;
  createdAt: Date;
  messageId: string | null;
};

export type MessageDTO = {
  id: string;
  taskId: string;
  author: PublicUser;
  body: string;
  createdAt: Date;
  mentions: PublicUser[];
  attachments: AttachmentDTO[];
};

export type FollowUpDTO = {
  id: string;
  taskId: string;
  taskTitle: string;
  message: MessageDTO;
  requester: PublicUser;
  mentioned: PublicUser;
  resolvedAt: Date | null;
};

export type NotificationType =
  | "FRIEND_REQUEST"
  | "FRIEND_ACCEPTED"
  | "ADDED_TO_TASK"
  | "PART_ASSIGNED"
  | "PART_COMPLETED"
  | "MENTION"
  | "DUE_SOON";

export type NotificationDTO = {
  id: string;
  type: NotificationType;
  actor: PublicUser | null;
  taskId: string | null;
  taskTitle: string | null;
  data: Record<string, unknown>;
  readAt: Date | null;
  createdAt: Date;
  href: string;
};

export type ActivityType =
  | "TASK_CREATED"
  | "TASK_UPDATED"
  | "MEMBER_ADDED"
  | "MEMBER_REMOVED"
  | "PART_ASSIGNED"
  | "PART_UPDATED"
  | "PART_REMOVED"
  | "PART_DONE"
  | "PART_REOPENED"
  | "ATTACHMENT_ADDED";

export type ActivityDTO = {
  id: string;
  type: ActivityType;
  actor: PublicUser;
  data: Record<string, unknown>;
  createdAt: Date;
};

/** Prisma `select` for PublicUser — use everywhere a user is included. */
export const publicUserSelect = { id: true, username: true, name: true } as const;
