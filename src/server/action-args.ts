import { AppError } from "./errors";

// Server actions are public HTTP endpoints: their TypeScript parameter types are
// NOT enforced at runtime, and React will happily decode plain objects. Anything
// that reaches a Prisma `where` must be checked first, or `{ "not": "x" }` turns
// into a filter that matches every row.

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Throw VALIDATION unless every value is a plain id string. */
export function assertIds(...values: unknown[]): void {
  for (const v of values) {
    if (typeof v !== "string" || !ID_RE.test(v)) throw new AppError("VALIDATION", "Invalid id");
  }
}

export function assertBool(v: unknown): asserts v is boolean {
  if (typeof v !== "boolean") throw new AppError("VALIDATION", "Invalid value");
}

/** Throw VALIDATION unless `v` is a plain object (zod in the service validates its fields). */
export function assertObject(v: unknown): asserts v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new AppError("VALIDATION", "Invalid input");
}
