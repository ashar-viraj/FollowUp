"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { resolveFollowUpAction } from "@/app/(app)/follow-ups/actions";
import { Button } from "@/components/ui/button";

export function MarkAnsweredButton({ mentionId }: { mentionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await resolveFollowUpAction(mentionId);
          if (!r.ok) {
            toast.error(r.message);
            return;
          }
          toast.success("Marked as answered");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
      Mark answered
    </Button>
  );
}
