"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, SendHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkUploadable, deleteAttachmentRequest, isAbortError, readErrorMessage, uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { LIMITS } from "@/lib/validation";
import type { AttachmentDTO, MessageDTO, PublicUser, TaskMemberDTO } from "@/server/services/types";
import { AttachButton } from "./AttachButton";
import { FileIcon } from "./FileChip";
import { formatBytes, reviveMessage } from "./format";
import { filterMentionCandidates, mentionOptionId, MentionPicker } from "./MentionPicker";

const MAX_LINES = 8;
const MAX_ATTACHMENTS = 20;
/** Show the length counter once the body is this close to the limit. */
const COUNTER_FROM = LIMITS.messageMax - 400;

type PendingFile = {
  key: number;
  name: string;
  size: number;
  mime: string;
  progress: number;
  attachment: AttachmentDTO | null;
};

/** The `@query` being typed right before the caret, if any. */
function findMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|[^a-zA-Z0-9_.])@([a-zA-Z0-9_]{0,20})$/.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: m.index + m[1].length, query: m[2] };
}

export function Composer({
  taskId,
  viewer,
  members,
  onSent,
}: {
  taskId: string;
  viewer: PublicUser;
  members: TaskMemberDTO[];
  onSent(message: MessageDTO): void;
}) {
  const listId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const controllersRef = useRef(new Map<number, AbortController>());
  const nextKeyRef = useRef(1);

  const [body, setBody] = useState("");
  const [caret, setCaret] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [focused, setFocused] = useState(false);

  const others = useMemo(() => members.filter((m) => m.id !== viewer.id), [members, viewer.id]);
  const mention = useMemo(() => findMentionQuery(body, caret), [body, caret]);
  const candidates = useMemo(
    () => (mention ? filterMentionCandidates(others, mention.query) : []),
    [mention, others],
  );
  const pickerOpen = focused && mention !== null && mention.start !== dismissedAt && candidates.length > 0;
  const active = Math.max(0, Math.min(activeIndex, candidates.length - 1));

  const trimmedLength = body.trim().length;
  const uploading = pending.some((p) => p.attachment === null);
  const readyIds = pending.flatMap((p) => (p.attachment ? [p.attachment.id] : []));
  const tooLong = trimmedLength > LIMITS.messageMax;
  const canSend = !sending && !uploading && !tooLong && (trimmedLength > 0 || readyIds.length > 0);

  // Auto-grow up to MAX_LINES, then scroll.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 20;
    const max = line * MAX_LINES + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [body]);

  // Cancel in-flight uploads when the composer goes away.
  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const c of controllers.values()) c.abort();
      controllers.clear();
    };
  }, []);

  const updateFromTextarea = (el: HTMLTextAreaElement) => setCaret(el.selectionStart ?? el.value.length);

  const pick = (user: PublicUser) => {
    if (!mention) return;
    const before = body.slice(0, mention.start);
    let after = body.slice(caret);
    if (after.startsWith(" ")) after = after.slice(1);
    const insert = `@${user.username} `;
    const pos = before.length + insert.length;
    setBody(before + insert + after);
    setCaret(pos);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const addFiles = (files: File[]) => {
    const room = MAX_ATTACHMENTS - pending.length;
    if (files.length > room) toast.error(`You can attach up to ${MAX_ATTACHMENTS} files to a message`);
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        checkUploadable(file);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Can't upload that file");
        continue;
      }
      const key = nextKeyRef.current++;
      const controller = new AbortController();
      controllersRef.current.set(key, controller);
      setPending((p) => [
        ...p,
        { key, name: file.name, size: file.size, mime: file.type, progress: 0, attachment: null },
      ]);
      uploadFile(taskId, file, {
        purpose: "chat",
        signal: controller.signal,
        onProgress: (f) => setPending((p) => p.map((x) => (x.key === key ? { ...x, progress: f } : x))),
      })
        .then((attachment) => {
          if (!controllersRef.current.has(key)) {
            // Removed while finishing: discard it.
            void deleteAttachmentRequest(attachment.id).catch(() => {});
            return;
          }
          controllersRef.current.delete(key);
          setPending((p) => p.map((x) => (x.key === key ? { ...x, attachment, progress: 1 } : x)));
        })
        .catch((e: unknown) => {
          controllersRef.current.delete(key);
          if (!isAbortError(e)) toast.error(e instanceof Error ? e.message : "Upload failed");
          setPending((p) => p.filter((x) => x.key !== key));
        });
    }
  };

  const removePending = (item: PendingFile) => {
    const controller = controllersRef.current.get(item.key);
    controllersRef.current.delete(item.key);
    controller?.abort();
    setPending((p) => p.filter((x) => x.key !== item.key));
    if (item.attachment) {
      deleteAttachmentRequest(item.attachment.id).catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : "Couldn't remove the file"),
      );
    }
  };

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, ...(readyIds.length > 0 ? { attachmentIds: readyIds } : {}) }),
      });
      if (!res.ok) {
        toast.error(await readErrorMessage(res, "Couldn't send the message"));
        return;
      }
      const message = reviveMessage(await res.json());
      setBody("");
      setCaret(0);
      setDismissedAt(null);
      setPending([]);
      onSent(message);
    } catch {
      toast.error("Couldn't send the message. Check your connection.");
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (pickerOpen && mention) {
      const n = candidates.length;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((active + 1) % n);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((active - 1 + n) % n);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        pick(candidates[active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDismissedAt(mention.start);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const showCounter = body.length >= COUNTER_FROM;

  return (
    <form
      className="shrink-0 border-t p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer.files);
        if (files.length === 0) return;
        e.preventDefault();
        addFiles(files);
      }}
    >
      {pending.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Files to send">
          {pending.map((p) => (
              <li
                key={p.key}
                className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-muted/40 py-0.5 pr-0.5 pl-2 text-sm"
              >
                {p.attachment ? (
                  <FileIcon mime={p.mime} />
                ) : (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
                )}
                <span className="max-w-40 min-w-0 truncate">{p.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {p.attachment ? formatBytes(p.size) : `${Math.round(p.progress * 100)}%`}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => removePending(p)}
                >
                  <X />
                </Button>
              </li>
          ))}
        </ul>
      )}
      <div className="relative flex items-end gap-1 rounded-lg border border-input bg-background p-1 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
        {pickerOpen && (
          <MentionPicker
            id={listId}
            candidates={candidates}
            activeIndex={active}
            onPick={pick}
            onHover={setActiveIndex}
          />
        )}
        <AttachButton onFiles={addFiles} disabled={sending} />
        <textarea
          ref={textareaRef}
          rows={1}
          value={body}
          readOnly={sending}
          placeholder="Message… type @ to tag someone"
          aria-label="Message"
          aria-autocomplete="list"
          aria-controls={pickerOpen ? listId : undefined}
          aria-activedescendant={pickerOpen ? mentionOptionId(listId, candidates[active].id) : undefined}
          aria-invalid={tooLong || undefined}
          className="min-h-8 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-base leading-6 outline-none placeholder:text-muted-foreground md:text-sm"
          onChange={(e) => {
            const value = e.target.value;
            setBody(value);
            updateFromTextarea(e.target);
            setActiveIndex(0);
            if (dismissedAt !== null && value[dismissedAt] !== "@") setDismissedAt(null);
          }}
          onSelect={(e) => updateFromTextarea(e.currentTarget)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActiveIndex(0);
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (files.length === 0) return;
            e.preventDefault();
            addFiles(files);
          }}
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Send message"
          title={uploading ? "Waiting for uploads to finish" : "Send (Enter)"}
          disabled={!canSend}
        >
          {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
        </Button>
      </div>
      {showCounter && (
        <p
          className={cn("mt-1 text-right text-xs tabular-nums", tooLong ? "text-destructive" : "text-muted-foreground")}
          aria-live="polite"
        >
          {body.length.toLocaleString()} / {LIMITS.messageMax.toLocaleString()}
        </p>
      )}
    </form>
  );
}
