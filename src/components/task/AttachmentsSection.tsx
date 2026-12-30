import type * as React from "react";
import { listAttachments } from "@/server/services/attachments";
import type { PublicUser } from "@/server/services/types";
import { AttachmentsPanel } from "./AttachmentsPanel";

/** Server entry for the task's "Files" tab. */
export async function AttachmentsSection(props: {
  taskId: string;
  viewer: PublicUser;
  isOwner: boolean;
}): Promise<React.JSX.Element> {
  const attachments = await listAttachments(props.viewer.id, props.taskId);
  return (
    <AttachmentsPanel
      taskId={props.taskId}
      viewerId={props.viewer.id}
      isOwner={props.isOwner}
      attachments={attachments}
    />
  );
}
