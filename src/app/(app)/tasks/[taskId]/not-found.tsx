import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function TaskNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <SearchX className="size-6 text-muted-foreground" aria-hidden />
      </span>
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Task not found</h1>
        <p className="text-sm text-muted-foreground">
          It may have been deleted, or you’re not a member of it. Ask the owner to add you.
        </p>
      </div>
      <Button asChild variant="outline">
        <Link href="/">Back to your tasks</Link>
      </Button>
    </div>
  );
}
