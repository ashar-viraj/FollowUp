"use client";
import { useState, useSyncExternalStore } from "react";
import { ListChecks, MessagesSquare } from "lucide-react";
import { cn } from "@/lib/utils";

type View = "details" | "chat";

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
const getHash = () => window.location.hash;

/**
 * lg and up: details on the left, a sticky chat column on the right.
 * Below lg: one column with a Details/Chat switch. The inactive side is hidden with CSS,
 * never unmounted, so the chat keeps its state and socket listeners. `#chat` opens Chat.
 */
export function TaskPageShell({ details, chat }: { details: React.ReactNode; chat: React.ReactNode }) {
  const hash = useSyncExternalStore(subscribeHash, getHash, () => "");
  // The user's pick wins until the hash changes again.
  const [choice, setChoice] = useState<{ view: View; hash: string } | null>(null);
  const view: View = choice && choice.hash === hash ? choice.view : hash === "#chat" ? "chat" : "details";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:gap-6">
      <div role="group" aria-label="Task view" className="flex rounded-lg bg-muted p-[3px] lg:hidden">
        {(
          [
            { value: "details", label: "Details", icon: ListChecks },
            { value: "chat", label: "Chat", icon: MessagesSquare },
          ] as const
        ).map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => setChoice({ view: value, hash })}
            className={cn(
              "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              view === value && "bg-background text-foreground shadow-sm dark:bg-input/30",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className={cn("min-w-0 lg:block", view !== "details" && "hidden")}>{details}</div>
      <aside
        aria-label="Task chat"
        className={cn(
          "h-[calc(100svh-11rem)] min-h-[420px] min-w-0 lg:sticky lg:top-20 lg:block lg:h-[calc(100svh-7rem)] lg:self-start",
          view !== "chat" && "hidden",
        )}
      >
        {chat}
      </aside>
    </div>
  );
}
