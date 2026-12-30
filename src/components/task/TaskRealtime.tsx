"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTaskChannel } from "@/hooks/useTaskChannel";
import { isRemovalExpected } from "./realtime-suppress";

/** Mounted once per task page: refreshes on `task:changed`, leaves on `task:removed`. */
export function TaskRealtime({ taskId }: { taskId: string }) {
  const router = useRouter();
  useTaskChannel(taskId, {
    onChanged: () => router.refresh(),
    onRemoved: () => {
      if (isRemovalExpected(taskId)) return;
      toast("You were removed from this task");
      router.replace("/");
    },
  });
  return null;
}
