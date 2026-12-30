import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDb } from "./helpers/db";
import { makePart, makeTask, makeUser } from "./helpers/factories";

describe("schema", () => {
  beforeEach(resetDb);

  it("rejects two parts for the same assignee on one task", async () => {
    const a = await makeUser();
    const t = await makeTask(a.id);
    await makePart(t.id, a.id);
    await expect(db.taskPart.create({ data: { taskId: t.id, assigneeId: a.id } })).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("deleting a task cascades", async () => {
    const a = await makeUser();
    const t = await makeTask(a.id);
    await makePart(t.id, a.id);
    await db.message.create({ data: { taskId: t.id, authorId: a.id, body: "hi" } });
    await db.task.delete({ where: { id: t.id } });
    expect(await db.taskMember.count({ where: { taskId: t.id } })).toBe(0);
    expect(await db.taskPart.count({ where: { taskId: t.id } })).toBe(0);
    expect(await db.message.count({ where: { taskId: t.id } })).toBe(0);
  });
});
