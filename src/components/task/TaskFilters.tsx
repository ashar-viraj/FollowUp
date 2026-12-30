"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const SCOPES = [
  { value: "all", label: "All" },
  { value: "assigned", label: "Assigned to me" },
  { value: "owned", label: "Created by me" },
] as const;

const STATUSES = [
  { value: "all", label: "Any status" },
  { value: "OPEN", label: "In progress" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "DONE", label: "Done" },
  { value: "NO_PARTS", label: "No parts" },
] as const;

const PRIORITIES = [
  { value: "all", label: "Any priority" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
] as const;

const SORTS = [
  { value: "updated", label: "Recently updated" },
  { value: "due", label: "Due date" },
  { value: "priority", label: "Priority" },
] as const;

export type FilterValues = { scope: string; status: string; priority: string; sort: string };

const DEFAULTS: FilterValues = { scope: "all", status: "all", priority: "all", sort: "updated" };

/** Tabs, filters and sort kept in the URL. Wraps the list so it dims while the new list loads. */
export function TaskFilters({ values, children }: { values: FilterValues; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, start] = useTransition();

  function set(key: keyof FilterValues, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === DEFAULTS[key]) params.delete(key);
    else params.set(key, value);
    const qs = params.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div role="group" aria-label="Show tasks" className="inline-flex w-full rounded-lg bg-muted p-[3px] md:w-fit">
          {SCOPES.map((s) => {
            const active = values.scope === s.value;
            return (
              <button
                key={s.value}
                type="button"
                aria-pressed={active}
                onClick={() => set("scope", s.value)}
                className={cn(
                  "h-7 flex-1 rounded-md px-2 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:flex-none md:px-3",
                  active && "bg-background text-foreground shadow-sm dark:bg-input/30",
                )}
              >
                {s.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-3 gap-2 md:flex">
          <FilterSelect label="Status" value={values.status} options={STATUSES} onChange={(v) => set("status", v)} />
          <FilterSelect label="Priority" value={values.priority} options={PRIORITIES} onChange={(v) => set("priority", v)} />
          <FilterSelect label="Sort by" value={values.sort} options={SORTS} onChange={(v) => set("sort", v)} />
        </div>
      </div>
      <div aria-busy={pending} className={cn("transition-opacity", pending && "opacity-60")}>
        {children}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className="w-full min-w-0 md:w-auto">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
