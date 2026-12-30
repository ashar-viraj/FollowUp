import { describe, expect, it } from "vitest";
import { deriveTaskStatus } from "@/lib/task-status";

const now = new Date("2026-06-15T12:00:00.000Z");
const past = new Date(now.getTime() - 24 * 60 * 60 * 1000);
const future = new Date(now.getTime() + 24 * 60 * 60 * 1000);

describe("deriveTaskStatus", () => {
  it("no parts and no due date → NO_PARTS", () => {
    expect(deriveTaskStatus([], null, now)).toBe("NO_PARTS");
  });

  it("no parts but past due → OVERDUE", () => {
    expect(deriveTaskStatus([], past, now)).toBe("OVERDUE");
    expect(deriveTaskStatus([], future, now)).toBe("NO_PARTS");
  });

  it("some parts open → OPEN", () => {
    expect(deriveTaskStatus([{ done: true }, { done: false }], null, now)).toBe("OPEN");
  });

  it("all parts done → DONE, even when past due", () => {
    expect(deriveTaskStatus([{ done: true }], past, now)).toBe("DONE");
    expect(deriveTaskStatus([{ done: true }, { done: true }], null, now)).toBe("DONE");
  });

  it("due exactly now is not overdue", () => {
    expect(deriveTaskStatus([{ done: false }], new Date(now), now)).toBe("OPEN");
  });

  it("overdue one millisecond after dueAt", () => {
    expect(deriveTaskStatus([{ done: false }], new Date(now.getTime() - 1), now)).toBe("OVERDUE");
  });

  it("a task due 'today' (end of local day) is never overdue during that local day", () => {
    const day = new Date(2026, 5, 15); // local midnight
    const dueAt = new Date(2026, 5, 15, 23, 59, 59, 999); // end of that local day
    const moments = [
      new Date(2026, 5, 15, 0, 0, 0, 0),
      new Date(2026, 5, 15, 9, 30),
      new Date(2026, 5, 15, 23, 59, 59, 998),
      dueAt,
    ];
    expect(day.getDate()).toBe(15);
    for (const m of moments) {
      expect(deriveTaskStatus([{ done: false }], dueAt, m)).toBe("OPEN");
      expect(deriveTaskStatus([], dueAt, m)).toBe("NO_PARTS");
    }
    const justAfter = new Date(dueAt.getTime() + 1);
    expect(deriveTaskStatus([{ done: false }], dueAt, justAfter)).toBe("OVERDUE");
    expect(deriveTaskStatus([], dueAt, justAfter)).toBe("OVERDUE");
  });
});
