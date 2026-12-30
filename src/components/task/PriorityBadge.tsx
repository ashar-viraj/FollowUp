import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Priority } from "@/server/services/types";

export const PRIORITY_LABELS: Record<Priority, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

const STYLE: Record<Priority, { icon: typeof ArrowUp; className: string }> = {
  HIGH: { icon: ArrowUp, className: "text-orange-700 dark:text-orange-400" },
  MEDIUM: { icon: Minus, className: "text-muted-foreground" },
  LOW: { icon: ArrowDown, className: "text-muted-foreground" },
};

export function PriorityBadge({ priority, className }: { priority: Priority | null; className?: string }) {
  if (!priority) return null;
  const { icon: Icon, className: tone } = STYLE[priority];
  return (
    <Badge variant="outline" className={cn("border-border", tone, className)}>
      <Icon aria-hidden />
      {PRIORITY_LABELS[priority]}
      <span className="sr-only"> priority</span>
    </Badge>
  );
}
