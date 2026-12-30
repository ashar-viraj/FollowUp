import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TaskForm } from "@/components/task/TaskForm";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage() {
  await requirePageUser();
  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <Link
        href="/"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to tasks
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-lg font-semibold">New task</h1>
          </CardTitle>
          <CardDescription>
            Create the task first. Then add friends and give each person their part.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TaskForm />
        </CardContent>
      </Card>
    </div>
  );
}
