import { beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { searchUsers, updateProfile } from "@/server/services/users";
import { resetDb } from "../helpers/db";
import { makeUser } from "../helpers/factories";

describe("users", () => {
  beforeEach(resetDb);

  it("signUpEmail stores lowercase username", async () => {
    await auth.api.signUpEmail({
      body: { email: "ann@x.com", password: "password123", name: "Ann", username: "Ann_1" },
    });
    const u = await db.user.findUniqueOrThrow({ where: { email: "ann@x.com" } });
    expect(u.username).toBe("ann_1");
  });

  it("rejects sign-up without a username", async () => {
    await expect(
      auth.api.signUpEmail({ body: { email: "nou@x.com", password: "password123", name: "No U" } }),
    ).rejects.toBeTruthy();
    expect(await db.user.count()).toBe(0);
  });

  it("duplicate email is rejected", async () => {
    const body = { email: "dup@x.com", password: "password123", name: "D", username: "dup1" };
    await auth.api.signUpEmail({ body });
    await expect(auth.api.signUpEmail({ body: { ...body, username: "dup2" } })).rejects.toBeTruthy();
  });

  it("searchUsers matches username prefix and exact email only", async () => {
    const a = await makeUser({ username: "ann" });
    const bob = await makeUser({ username: "bob", email: "bob@x.com" });
    expect((await searchUsers(a.id, "bo")).map((u) => u.id)).toEqual([bob.id]);
    expect(await searchUsers(a.id, "bob@x")).toEqual([]);
    expect((await searchUsers(a.id, "BOB@x.com")).map((u) => u.id)).toEqual([bob.id]);
    expect(await searchUsers(a.id, "ann")).toEqual([]);
  });

  it("updateProfile rejects taken username with CONFLICT", async () => {
    const a = await makeUser({ username: "ann" });
    await makeUser({ username: "bob" });
    await expect(updateProfile(a.id, { username: "Bob" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await updateProfile(a.id, { username: "Annie" })).username).toBe("annie");
  });
});
