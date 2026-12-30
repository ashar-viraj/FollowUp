import { z } from "zod";

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export const LIMITS = {
  titleMax: 120,
  taskDescriptionMax: 5000,
  partDescriptionMax: 1000,
  messageMax: 4000,
  attachmentMaxBytes: 10 * 1024 * 1024,
  nameMax: 60,
  passwordMin: 8,
  messagesPageSize: 50,
} as const;

export const prioritySchema = z.enum(["LOW", "MEDIUM", "HIGH"]);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_RE, "Username must be 3–20 characters: letters, numbers or _");

export const nameSchema = z.string().trim().min(1, "Name is required").max(LIMITS.nameMax);

export const signUpSchema = z.object({
  name: nameSchema,
  username: usernameSchema,
  email: z.email("Enter a valid email").trim().toLowerCase(),
  password: z.string().min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters`),
});

export const loginSchema = z.object({
  email: z.email("Enter a valid email").trim().toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

export const profileSchema = z.object({
  name: nameSchema.optional(),
  username: usernameSchema.optional(),
});

const dueAtSchema = z.coerce.date().nullable().optional();

export const taskInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(LIMITS.titleMax, `Title must be at most ${LIMITS.titleMax} characters`),
  description: z
    .string()
    .trim()
    .max(LIMITS.taskDescriptionMax)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  dueAt: dueAtSchema,
  priority: prioritySchema.optional(),
});
export type TaskInput = z.input<typeof taskInputSchema>;

export const partInputSchema = z.object({
  assigneeId: z.string().min(1),
  description: z
    .string()
    .trim()
    .max(LIMITS.partDescriptionMax)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  dueAt: dueAtSchema,
  priority: prioritySchema.nullable().optional(),
});
export type PartInput = z.input<typeof partInputSchema>;
