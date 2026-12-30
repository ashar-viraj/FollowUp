import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endOfLocalDay, toDateInputValue } from "@/lib/due-date";

describe("due-date helpers", () => {
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Asia/Kolkata";
  });
  afterAll(() => {
    process.env.TZ = originalTz;
  });

  it("endOfLocalDay is the local 23:59:59.999 of that date", () => {
    expect(endOfLocalDay("2026-12-30").toISOString()).toBe("2026-12-30T18:29:59.999Z");
  });

  it("rejects malformed input", () => {
    expect(() => endOfLocalDay("30/12/2026")).toThrow();
  });

  it("toDateInputValue round-trips the local date", () => {
    expect(toDateInputValue(endOfLocalDay("2026-01-05"))).toBe("2026-01-05");
    expect(toDateInputValue(new Date("2026-12-30T20:00:00.000Z"))).toBe("2026-12-31");
    expect(toDateInputValue(null)).toBe("");
  });
});
