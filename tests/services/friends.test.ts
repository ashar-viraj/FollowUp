import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { notify } from "@/server/services/notifications";
import {
  areFriends,
  cancelFriendRequest,
  listFriendRequests,
  listFriends,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
} from "@/server/services/friends";
import { resetDb } from "../helpers/db";
import { makeFriends, makeUser } from "../helpers/factories";

vi.mock("@/server/services/notifications", () => ({ notify: vi.fn() }));
const notifyMock = vi.mocked(notify);

describe("friends", () => {
  beforeEach(async () => {
    await resetDb();
    notifyMock.mockClear();
  });

  it("request then accept → friends in both directions", async () => {
    const a = await makeUser();
    const b = await makeUser();
    expect(await sendFriendRequest(a.id, b.id)).toEqual({ status: "PENDING" });
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: b.id, type: "FRIEND_REQUEST", actorId: a.id }),
    );
    expect(await areFriends(a.id, b.id)).toBe(false);

    const { incoming } = await listFriendRequests(b.id);
    expect(incoming).toHaveLength(1);
    expect(incoming[0].from).toEqual(a);
    const { outgoing } = await listFriendRequests(a.id);
    expect(outgoing[0].to).toEqual(b);

    notifyMock.mockClear();
    await respondFriendRequest(b.id, incoming[0].id, true);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: a.id, type: "FRIEND_ACCEPTED", actorId: b.id }),
    );
    expect(await areFriends(a.id, b.id)).toBe(true);
    expect(await areFriends(b.id, a.id)).toBe(true);
    expect(await listFriends(a.id)).toEqual([b]);
    expect(await listFriends(b.id)).toEqual([a]);
    expect(await listFriendRequests(b.id)).toEqual({ incoming: [], outgoing: [] });
  });

  it("crossing requests (A→B pending, then B→A) → one ACCEPTED row", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await sendFriendRequest(a.id, b.id);
    notifyMock.mockClear();
    expect(await sendFriendRequest(b.id, a.id)).toEqual({ status: "ACCEPTED" });
    const rows = await db.friendship.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("ACCEPTED");
    expect(await areFriends(a.id, b.id)).toBe(true);
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: a.id, type: "FRIEND_ACCEPTED", actorId: b.id }),
    );
  });

  it("self request → VALIDATION; unknown user → NOT_FOUND", async () => {
    const a = await makeUser();
    await expect(sendFriendRequest(a.id, a.id)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(sendFriendRequest(a.id, "nobody")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("duplicate request or already friends → CONFLICT", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const c = await makeUser();
    await sendFriendRequest(a.id, b.id);
    await expect(sendFriendRequest(a.id, b.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await makeFriends(a.id, c.id);
    await expect(sendFriendRequest(a.id, c.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(sendFriendRequest(c.id, a.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.friendship.count()).toBe(2);
  });

  it("only the addressee may respond (others → NOT_FOUND)", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const c = await makeUser();
    await sendFriendRequest(a.id, b.id);
    const req = await db.friendship.findFirstOrThrow();
    await expect(respondFriendRequest(a.id, req.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(respondFriendRequest(c.id, req.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(respondFriendRequest(b.id, "nope", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await areFriends(a.id, b.id)).toBe(false);
  });

  it("declining deletes the row; a new request is then possible", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await sendFriendRequest(a.id, b.id);
    const req = await db.friendship.findFirstOrThrow();
    await respondFriendRequest(b.id, req.id, false);
    expect(await db.friendship.count()).toBe(0);
    expect(await sendFriendRequest(a.id, b.id)).toEqual({ status: "PENDING" });
  });

  it("an accepted request can't be responded to again", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await sendFriendRequest(a.id, b.id);
    const req = await db.friendship.findFirstOrThrow();
    await respondFriendRequest(b.id, req.id, true);
    await expect(respondFriendRequest(b.id, req.id, false)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await areFriends(a.id, b.id)).toBe(true);
  });

  it("only the requester can cancel a pending request", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await sendFriendRequest(a.id, b.id);
    const req = await db.friendship.findFirstOrThrow();
    await expect(cancelFriendRequest(b.id, req.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await cancelFriendRequest(a.id, req.id);
    expect(await db.friendship.count()).toBe(0);
  });

  it("removeFriend works from either side; not friends → NOT_FOUND", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await makeFriends(a.id, b.id);
    await removeFriend(b.id, a.id);
    expect(await areFriends(a.id, b.id)).toBe(false);
    await expect(removeFriend(a.id, b.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("removeFriend doesn't delete a pending request", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await sendFriendRequest(a.id, b.id);
    await expect(removeFriend(a.id, b.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.friendship.count()).toBe(1);
  });

  it("listFriends is sorted by name", async () => {
    const a = await makeUser();
    const z = await makeUser({ name: "Zoe" });
    const m = await makeUser({ name: "Mia" });
    await makeFriends(a.id, z.id);
    await makeFriends(m.id, a.id);
    expect((await listFriends(a.id)).map((u) => u.name)).toEqual(["Mia", "Zoe"]);
  });
});
