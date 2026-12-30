import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath (review finding #4)", () => {
  it("keeps same-origin paths", () => {
    expect(safeNextPath("/tasks/abc?x=1#chat")).toBe("/tasks/abc?x=1#chat");
    expect(safeNextPath("/")).toBe("/");
  });
  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
  ])("rejects %j", (bad) => {
    expect(safeNextPath(bad)).toBe("/");
  });
  it("rejects non-strings", () => {
    expect(safeNextPath(["/a"])).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
  });
});
