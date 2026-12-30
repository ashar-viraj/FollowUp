export type AppErrorCode = "NOT_FOUND" | "FORBIDDEN" | "VALIDATION" | "CONFLICT";

const DEFAULT_MESSAGES: Record<AppErrorCode, string> = {
  NOT_FOUND: "Not found",
  FORBIDDEN: "You don't have permission to do that",
  VALIDATION: "Invalid input",
  CONFLICT: "That already exists",
};

export class AppError extends Error {
  constructor(
    public code: AppErrorCode,
    message?: string,
  ) {
    super(message ?? DEFAULT_MESSAGES[code]);
    this.name = "AppError";
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

export const HTTP_STATUS: Record<AppErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  VALIDATION: 400,
  CONFLICT: 409,
};

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: AppErrorCode; message: string };

/** Run a service call and convert AppErrors into a serialisable result for server actions. */
export async function toActionResult<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (isAppError(e)) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}

/** Convert a thrown error into a JSON Response for route handlers. */
export function errorResponse(e: unknown): Response {
  if (isAppError(e)) {
    return Response.json({ error: e.code, message: e.message }, { status: HTTP_STATUS[e.code] });
  }
  console.error(e);
  return Response.json({ error: "INTERNAL", message: "Something went wrong" }, { status: 500 });
}

/** Parse with a zod schema, throwing AppError('VALIDATION') with the first issue's message. */
export function parseOrThrow<T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } } },
  value: unknown,
): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue?.path?.length ? `${String(issue.path.join("."))}: ` : "";
    throw new AppError("VALIDATION", `${field}${issue?.message ?? "Invalid input"}`);
  }
  return r.data;
}
