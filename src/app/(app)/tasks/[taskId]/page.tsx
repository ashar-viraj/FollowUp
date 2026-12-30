import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Lightbulb } from "lucide-react";
import { TaskChatSection } from "@/components/chat/TaskChatSection";
import { ActivityTimeline } from "@/components/task/ActivityTimeline";
import { AttachmentsSection } from "@/components/task/AttachmentsSection";
import { MembersPanel } from "@/components/task/MembersPanel";
import { PartsList } from "@/components/task/PartsList";
import { TaskHeader } from "@/components/task/TaskHeader";
import { TaskPageShell } from "@/components/task/TaskPageShell";
import { TaskRealtime } from "@/components/task/TaskRealtime";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requirePageUser } from "@/lib/session";
import { isAppError } from "@/server/errors";
import { listActivity } from "@/server/services/activity";
import { listAddableFriends } from "@/server/services/members";
import { getTaskDetail } from "@/server/services/tasks";
import type { TaskDetail } from "@/server/services/types";

// Shared by generateMetadata and the page within one request.
const getTask = cache((userId: string, taskId: string) => getTaskDetail(userId, taskId));

async function loadTask(userId: string, taskId: string): Promise<TaskDetail> {
  try {
    return await getTask(userId, taskId);
  } catch (e) {
    if (isAppError(e) && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export async function generateMetadata(props: PageProps<"/tasks/[taskId]">): Promise<Metadata> {
  const { taskId } = await props.params;
  const viewer = await requirePageUser();
  try {
    const task = await getTask(viewer.id, taskId);
    return { title: task.title };
  } catch {
    return { title: "Task not found" };
  }
}

const tabContentClass = "mt-2 data-[state=inactive]:hidden";

export default async function TaskPage(props: PageProps<"/tasks/[taskId]">) {
  const { taskId } = await props.params;
  const viewer = await requirePageUser();
  const task = await loadTask(viewer.id, taskId);
  const isOwner = task.viewerRole === "OWNER";
  const [activity, addable] = await Promise.all([
    listActivity(viewer.id, taskId),
    isOwner ? listAddableFriends(viewer.id, taskId) : Promise.resolve([]),
  ]);
  const partDoneByUser = Object.fromEntries(task.parts.map((p) => [p.assignee.id, p.done]));
  const showGettingStarted = isOwner && task.members.length === 1 && task.parts.length === 0;

  const details = (
    <div className="grid gap-6">
      <TaskHeader task={task} viewerId={viewer.id} />
      {showGettingStarted && (
        <div className="flex gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p>
            <span className="font-medium">Next steps:</span>{" "}
            <span className="text-muted-foreground">
              add friends on the Members tab, then assign each person their part on the Parts tab.
            </span>
          </p>
        </div>
      )}
      <Tabs defaultValue="parts">
        <TabsList className="w-full sm:w-fit">
          <TabsTrigger value="parts">
            Parts{" "}
            <span className="hidden text-xs text-muted-foreground tabular-nums min-[400px]:inline">
              {task.partsDone}/{task.partsTotal}
            </span>
          </TabsTrigger>
          <TabsTrigger value="members">
            Members{" "}
            <span className="hidden text-xs text-muted-foreground tabular-nums min-[400px]:inline">{task.members.length}</span>
          </TabsTrigger>
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="parts" forceMount className={tabContentClass}>
          <PartsList
            taskId={task.id}
            parts={task.parts}
            members={task.members}
            viewerId={viewer.id}
            isOwner={isOwner}
          />
        </TabsContent>
        <TabsContent value="members" forceMount className={tabContentClass}>
          <MembersPanel
            taskId={task.id}
            members={task.members}
            viewerId={viewer.id}
            isOwner={isOwner}
            addable={addable}
            partDoneByUser={partDoneByUser}
          />
        </TabsContent>
        <TabsContent value="files" forceMount className={tabContentClass}>
          <AttachmentsSection taskId={task.id} viewer={viewer} isOwner={isOwner} />
        </TabsContent>
        <TabsContent value="activity" forceMount className={tabContentClass}>
          <ActivityTimeline events={activity} viewerId={viewer.id} />
        </TabsContent>
      </Tabs>
    </div>
  );

  return (
    <>
      <TaskRealtime taskId={task.id} />
      <TaskPageShell
        details={details}
        chat={<TaskChatSection taskId={task.id} viewer={viewer} members={task.members} />}
      />
    </>
  );
}
