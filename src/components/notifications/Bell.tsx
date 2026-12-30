// PLACEHOLDER — replaced by the notifications UI (Task 9). Keep the export name `Bell` (no props).
"use client";
import { Bell as BellIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Bell() {
  return (
    <Button asChild variant="ghost" size="icon" aria-label="Notifications">
      <Link href="/notifications"><BellIcon /></Link>
    </Button>
  );
}
