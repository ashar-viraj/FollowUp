import type * as React from "react";
import { listFollowUps } from "@/server/services/followups";
import { listMessages } from "@/server/services/chat";
import type { PublicUser, TaskMemberDTO } from "@/server/services/types";
import { ChatPanel } from "./ChatPanel";

/** Server entry for a task's chat: loads the newest page and the viewer's open follow-ups here. */
export async function TaskChatSection(props: {
  taskId: string;
  viewer: PublicUser;
  members: TaskMemberDTO[];
}): Promise<React.JSX.Element> {
  const { taskId, viewer, members } = props;
  const [page, received] = await Promise.all([
    listMessages(viewer.id, taskId),
    listFollowUps(viewer.id, { direction: "received", status: "open" }),
  ]);
  const openFollowUps = received
    .filter((f) => f.taskId === taskId)
    .map((f) => ({ id: f.id, messageId: f.message.id }));

  return (
    <ChatPanel
      taskId={taskId}
      viewer={viewer}
      members={members}
      initialMessages={page.messages}
      initialCursor={page.nextCursor}
      initialFollowUps={openFollowUps}
    />
  );
}
