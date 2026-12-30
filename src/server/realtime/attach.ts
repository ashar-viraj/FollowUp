import type { Server as HttpServer } from "node:http";
import { Server as IOServer } from "socket.io";
import { getUserIdFromHeaders } from "@/lib/session-core";
import { isMember, requireMember } from "@/server/services/access";
import { getIo, setIo, taskRoom, userRoom } from "./emit";

type JoinAck = { ok: true } | { ok: false; error: "NOT_FOUND" };

function taskIdOf(payload: unknown): string | null {
  const id = (payload as { taskId?: unknown } | null | undefined)?.taskId;
  return typeof id === "string" && id.length > 0 && id.length <= 100 ? id : null;
}

/** Attach Socket.IO to the HTTP server, authenticate handshakes, wire rooms, and register with setIo(). */
export function attachSocketServer(http: HttpServer): IOServer | null {
  // Dev HMR / re-attach. io.close() also closes the HTTP server it is bound to, so
  // reuse an instance already bound to this server and only close a stale one.
  const previous = getIo();
  if (previous) {
    if (previous.httpServer === http) return previous;
    setIo(null);
    void previous.close().catch(() => {});
  }

  // Same origin as the Next.js app, default path /socket.io.
  const io = new IOServer(http);

  io.use(async (socket, next) => {
    try {
      const headers = new Headers({ cookie: socket.handshake.headers.cookie ?? "" });
      const userId = await getUserIdFromHeaders(headers);
      if (!userId) return next(new Error("UNAUTHORIZED"));
      socket.data.userId = userId;
      next();
    } catch (e) {
      console.error("[socket] auth failed:", e);
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId as string;
    void socket.join(userRoom(userId));

    socket.on("task:join", async (payload: unknown, ack?: unknown) => {
      const reply = (r: JoinAck) => {
        if (typeof ack === "function") ack(r);
      };
      const taskId = taskIdOf(payload);
      if (!taskId) return reply({ ok: false, error: "NOT_FOUND" });
      try {
        await requireMember(userId, taskId);
      } catch {
        return reply({ ok: false, error: "NOT_FOUND" });
      }
      await socket.join(taskRoom(taskId));
      // Close the check-then-join race: if removeMember committed (and ran
      // socketsLeave) between the check above and the join, undo the join.
      if (!(await isMember(userId, taskId))) {
        await socket.leave(taskRoom(taskId));
        return reply({ ok: false, error: "NOT_FOUND" });
      }
      reply({ ok: true });
    });

    socket.on("task:leave", (payload: unknown) => {
      const taskId = taskIdOf(payload);
      if (taskId) void socket.leave(taskRoom(taskId));
    });
  });

  setIo(io);
  return io;
}
