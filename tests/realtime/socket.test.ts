import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket } from "socket.io-client";
import type { Server as IOServer } from "socket.io";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachSocketServer } from "@/server/realtime/attach";
import { emitToTask, emitToUser, getIo, removeUserFromTaskRoom, setIo } from "@/server/realtime/emit";
import { resetDb } from "../helpers/db";
import { makeTask, signUpWithCookie } from "../helpers/factories";

type Ack = { ok: true } | { ok: false; error: string };

let http: HttpServer;
let io: IOServer;
let url: string;
const sockets: Socket[] = [];

function connect(cookie?: string): Socket {
  const s = ioClient(url, {
    transports: ["websocket"],
    extraHeaders: cookie ? { cookie } : {},
    reconnection: false,
    forceNew: true,
  });
  sockets.push(s);
  return s;
}

function connected(s: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (s.connected) return resolve();
    s.once("connect", () => resolve());
    s.once("connect_error", reject);
  });
}

function join(s: Socket, taskId: unknown): Promise<Ack> {
  return s.timeout(2000).emitWithAck("task:join", { taskId });
}

function nextEvent<T = unknown>(s: Socket, event: string, ms = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    s.once(event, (p: T) => {
      clearTimeout(t);
      resolve(p);
    });
  });
}

/** Resolves with the payloads received for `event` during `ms`. */
function collect(s: Socket, event: string, ms = 300): Promise<unknown[]> {
  const got: unknown[] = [];
  const h = (p: unknown) => got.push(p);
  s.on(event, h);
  return new Promise((resolve) =>
    setTimeout(() => {
      s.off(event, h);
      resolve(got);
    }, ms),
  );
}

describe("socket server", () => {
  beforeAll(async () => {
    http = createServer();
    const attached = attachSocketServer(http);
    if (!attached) throw new Error("attachSocketServer returned null");
    io = attached;
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });

  beforeEach(resetDb);

  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    for (const s of sockets.splice(0)) s.disconnect();
    await new Promise<void>((r) => io.close(() => r()));
    setIo(null);
  });

  it("registers itself with setIo", () => {
    expect(getIo()).toBe(io);
  });

  it("rejects connection without session", async () => {
    const s = connect();
    const err = await new Promise<Error>((resolve) => s.once("connect_error", resolve));
    expect(err.message).toBe("UNAUTHORIZED");
  });

  it("rejects connection with a bogus session cookie", async () => {
    const s = connect("better-auth.session_token=nope.nope");
    const err = await new Promise<Error>((resolve) => s.once("connect_error", resolve));
    expect(err.message).toBe("UNAUTHORIZED");
  });

  it("non-member cannot join task", async () => {
    const a = await signUpWithCookie({ username: "ann" });
    const b = await signUpWithCookie({ username: "bob" });
    const task = await makeTask(a.user.id);
    const sb = connect(b.cookie);
    await connected(sb);
    expect(await join(sb, task.id)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await join(sb, "does-not-exist")).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await join(sb, 42)).toEqual({ ok: false, error: "NOT_FOUND" });
    const got = collect(sb, "message:new");
    emitToTask(task.id, "message:new", { id: "m1" });
    expect(await got).toEqual([]);
  });

  it("member receives events emitted with emitToTask", async () => {
    const a = await signUpWithCookie({ username: "ann" });
    const b = await signUpWithCookie({ username: "bob" });
    const task = await makeTask(a.user.id, { memberIds: [b.user.id] });
    const sb = connect(b.cookie);
    await connected(sb);
    expect(await join(sb, task.id)).toEqual({ ok: true });
    const p = nextEvent(sb, "task:changed");
    emitToTask(task.id, "task:changed", { taskId: task.id });
    expect(await p).toEqual({ taskId: task.id });
  });

  it("task:leave stops delivery", async () => {
    const a = await signUpWithCookie({ username: "ann" });
    const task = await makeTask(a.user.id);
    const sa = connect(a.cookie);
    await connected(sa);
    expect(await join(sa, task.id)).toEqual({ ok: true });
    sa.emit("task:leave", { taskId: task.id });
    // Round-trip a join on another (missing) task to make sure the leave was processed.
    await join(sa, "x");
    const got = collect(sa, "message:new");
    emitToTask(task.id, "message:new", { id: "m1" });
    expect(await got).toEqual([]);
  });

  it("removed member stops receiving", async () => {
    const a = await signUpWithCookie({ username: "ann" });
    const b = await signUpWithCookie({ username: "bob" });
    const task = await makeTask(a.user.id, { memberIds: [b.user.id] });
    const sa = connect(a.cookie);
    const sb = connect(b.cookie);
    await Promise.all([connected(sa), connected(sb)]);
    expect(await join(sa, task.id)).toEqual({ ok: true });
    expect(await join(sb, task.id)).toEqual({ ok: true });

    removeUserFromTaskRoom(b.user.id, task.id);

    const gotA = collect(sa, "message:new");
    const gotB = collect(sb, "message:new");
    emitToTask(task.id, "message:new", { id: "m1" });
    expect(await gotB).toEqual([]);
    expect(await gotA).toEqual([{ id: "m1" }]);
  });

  it("emitToUser reaches all of a user's sockets", async () => {
    const a = await signUpWithCookie({ username: "ann" });
    const b = await signUpWithCookie({ username: "bob" });
    const s1 = connect(a.cookie);
    const s2 = connect(a.cookie);
    const sb = connect(b.cookie);
    await Promise.all([connected(s1), connected(s2), connected(sb)]);
    const payload = { id: "n1", type: "MENTION", unreadCount: 3 };
    const p1 = nextEvent(s1, "notification:new");
    const p2 = nextEvent(s2, "notification:new");
    const gotB = collect(sb, "notification:new");
    emitToUser(a.user.id, "notification:new", payload);
    expect(await p1).toEqual(payload);
    expect(await p2).toEqual(payload);
    expect(await gotB).toEqual([]);
  });
});
