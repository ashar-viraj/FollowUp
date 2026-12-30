// End-to-end realtime behaviour through the real services (Review Focus #2).
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as ioClient, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachSocketServer } from "@/server/realtime/attach";
import { getIo, setIo } from "@/server/realtime/emit";
import { postMessage } from "@/server/services/chat";
import { removeMember } from "@/server/services/members";
import { setPartDone } from "@/server/services/parts";
import { resetDb } from "../helpers/db";
import { makePart, makeTask, signUpWithCookie } from "../helpers/factories";

let http: HttpServer;
let url: string;
const sockets: Socket[] = [];

async function connectAndJoin(cookie: string, taskId: string): Promise<Socket> {
  const s = ioClient(url, { transports: ["websocket"], extraHeaders: { cookie }, reconnection: false, forceNew: true });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    s.once("connect", () => resolve());
    s.once("connect_error", reject);
  });
  const ack = await s.timeout(2000).emitWithAck("task:join", { taskId });
  expect(ack).toEqual({ ok: true });
  return s;
}

function collect(s: Socket, event: string, ms = 300): Promise<unknown[]> {
  const got: unknown[] = [];
  const h = (p: unknown) => got.push(p);
  s.on(event, h);
  return new Promise((resolve) => setTimeout(() => (s.off(event, h), resolve(got)), ms));
}

describe("realtime through services", () => {
  beforeAll(async () => {
    http = createServer();
    attachSocketServer(http);
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  beforeEach(resetDb);
  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });
  afterAll(async () => {
    await getIo()?.close();
    setIo(null);
  });

  it("member receives task:changed after setPartDone", async () => {
    const ann = await signUpWithCookie();
    const bob = await signUpWithCookie();
    const task = await makeTask(ann.user.id, { memberIds: [bob.user.id] });
    const part = await makePart(task.id, bob.user.id);
    const annSock = await connectAndJoin(ann.cookie, task.id);
    const got = collect(annSock, "task:changed", 500);
    await setPartDone(bob.user.id, part.id, true);
    expect(await got).toContainEqual({ taskId: task.id });
  });

  it("removed member stops receiving chat messages", async () => {
    const ann = await signUpWithCookie();
    const bob = await signUpWithCookie();
    const task = await makeTask(ann.user.id, { memberIds: [bob.user.id] });
    const bobSock = await connectAndJoin(bob.cookie, task.id);
    const annSock = await connectAndJoin(ann.cookie, task.id);

    const removed = collect(bobSock, "task:removed", 500);
    await removeMember(ann.user.id, task.id, bob.user.id);
    expect(await removed).toContainEqual({ taskId: task.id });

    const bobMsgs = collect(bobSock, "message:new", 400);
    const annMsgs = collect(annSock, "message:new", 400);
    await postMessage(ann.user.id, task.id, { body: "secret plan" });
    expect(await bobMsgs).toEqual([]);
    expect((await annMsgs).length).toBe(1);

    // Re-joining is refused now.
    const ack = await bobSock.timeout(2000).emitWithAck("task:join", { taskId: task.id });
    expect(ack).toEqual({ ok: false, error: "NOT_FOUND" });
  });
});
