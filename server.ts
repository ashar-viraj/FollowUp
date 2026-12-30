import "dotenv/config";
import { createServer } from "node:http";
import next from "next";
import { attachSocketServer } from "./src/server/realtime/attach";
import { startAttachmentSweeper } from "./src/server/jobs/attachment-sweeper";
import { startDueReminderLoop } from "./src/server/jobs/due-reminders";
import { ensureBucket } from "./src/server/storage";

const port = parseInt(process.env.PORT || "3000", 10);
const dev = process.env.NODE_ENV !== "production";

async function main() {
  const httpServer = createServer();
  const app = next({ dev, port, httpServer });
  const handle = app.getRequestHandler();
  await app.prepare();

  // Socket.IO handles /socket.io/*; everything else goes to Next.js.
  attachSocketServer(httpServer);
  httpServer.on("request", (req, res) => {
    if (req.url?.startsWith("/socket.io/")) return;
    void handle(req, res);
  });

  if (process.env.S3_AUTO_CREATE_BUCKET === "true") {
    await ensureBucket().catch((e) => console.error("[storage] ensureBucket failed:", e));
  }
  const stopReminders = startDueReminderLoop();
  const stopSweeper = startAttachmentSweeper();

  httpServer.listen(port, () => {
    console.log(`> FollowUp ready on http://localhost:${port} (${dev ? "development" : "production"})`);
  });

  const shutdown = () => {
    stopReminders();
    stopSweeper();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
