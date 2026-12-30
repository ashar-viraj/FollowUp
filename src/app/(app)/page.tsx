import type { Metadata } from "next";
import Link from "next/link";
import { ListTodo, Plus } from "lucide-react";
import { TaskFilters, type FilterValues } from "@/components/task/TaskFilters";
import { TaskList } from "@/components/task/TaskList";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/lib/session";
import { listMyTasks, type TaskListFilter } from "@/server/services/tasks";

export const metadata: Metadata = { title: "Your tasks" };

const pick = <T extends string>(v: string | string[] | undefined, allowed: readonly T[]): T | undefined => {
  const s = Array.isArray(v) ? v[0] : v;
  return allowed.includes(s as T) ? (s as T) : undefined;
};

export default async function DashboardPage(props: PageProps<"/">) {
  const user = await requirePageUser();
  const sp = await props.searchParams;

  const filter: TaskListFilter = {
    scope: pick(sp.scope, ["all", "assigned", "owned"] as const) ?? "all",
    status: pick(sp.status, ["NO_PARTS", "OPEN", "DONE", "OVERDUE"] as const),
    priority: pick(sp.priority, ["LOW", "MEDIUM", "HIGH"] as const),
    sort: pick(sp.sort, ["due", "priority", "updated"] as const) ?? "updated",
  };
  const values: FilterValues = {
    scope: filter.scope,
    status: filter.status ?? "all",
    priority: filter.priority ?? "all",
    sort: filter.sort,
  };
  const filtered = filter.scope !== "all" || !!filter.status || !!filter.priority;

  const tasks = await listMyTasks(user.id, filter);
  const hasAnyTask = tasks.length > 0 || (filtered && (await listMyTasks(user.id, { scope: "all", sort: "updated" })).length > 0);

  return (
    <div className="grid gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Your tasks</h1>
        <Button asChild>
          <Link href="/tasks/new">
            <Plus aria-hidden /> New task
          </Link>
        </Button>
      </div>

      {!hasAnyTask ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted">
            <ListTodo className="size-5 text-muted-foreground" aria-hidden />
          </span>
          <div className="grid gap-1">
            <h2 className="font-medium">No tasks yet</h2>
            <p className="text-sm text-muted-foreground">
              Create a task, add your friends, and give everyone their part.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/tasks/new">
              <Plus aria-hidden /> Create a task
            </Link>
          </Button>
        </div>
      ) : (
        <TaskFilters values={values}>
          {tasks.length > 0 ? (
            <TaskList tasks={tasks} />
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center">
              <p className="font-medium">No tasks match these filters</p>
              <Link href="/" className="text-sm text-primary underline-offset-4 hover:underline">
                Reset filters
              </Link>
            </div>
          )}
        </TaskFilters>
      )}
    </div>
  );
}
