"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { downloadHref, FileIcon } from "@/components/chat/FileChip";
import { formatBytes } from "@/components/chat/format";
import { LocalTime } from "@/components/chat/LocalTime";
import { UserAvatar } from "@/components/UserAvatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { checkUploadable, deleteAttachmentRequest, isAbortError, uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import type { AttachmentDTO } from "@/server/services/types";

type Upload = { key: number; name: string; size: number; mime: string; progress: number; error: string | null };

export function AttachmentsPanel({
  taskId,
  viewerId,
  isOwner,
  attachments,
}: {
  taskId: string;
  viewerId: string;
  isOwner: boolean;
  attachments: AttachmentDTO[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const controllersRef = useRef(new Map<number, AbortController>());
  const nextKeyRef = useRef(1);
  const dragDepthRef = useRef(0);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  /** Deleted here; hidden until the refreshed list arrives. */
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());

  const visible = attachments.filter((a) => !removed.has(a.id));

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const c of controllers.values()) c.abort();
      controllers.clear();
    };
  }, []);

  const patch = (key: number, p: Partial<Upload>) =>
    setUploads((cur) => cur.map((u) => (u.key === key ? { ...u, ...p } : u)));
  const drop = (key: number) => setUploads((cur) => cur.filter((u) => u.key !== key));

  const startUploads = (files: File[]) => {
    for (const file of files) {
      try {
        checkUploadable(file);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Can't upload that file");
        continue;
      }
      const key = nextKeyRef.current++;
      const controller = new AbortController();
      controllersRef.current.set(key, controller);
      setUploads((cur) => [...cur, { key, name: file.name, size: file.size, mime: file.type, progress: 0, error: null }]);
      uploadFile(taskId, file, { signal: controller.signal, onProgress: (f) => patch(key, { progress: f }) })
        .then(() => {
          drop(key);
          router.refresh();
        })
        .catch((e: unknown) => {
          if (isAbortError(e)) {
            drop(key);
            return;
          }
          const message = e instanceof Error ? e.message : "Upload failed";
          toast.error(message);
          patch(key, { error: message });
        })
        .finally(() => controllersRef.current.delete(key));
    }
  };

  const cancel = (u: Upload) => {
    const c = controllersRef.current.get(u.key);
    if (c) c.abort();
    else drop(u.key);
  };

  const remove = async (a: AttachmentDTO) => {
    setDeletingId(a.id);
    try {
      await deleteAttachmentRequest(a.id);
      setRemoved((cur) => new Set(cur).add(a.id));
      toast.success(`Deleted ${a.filename}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete the file");
    } finally {
      setDeletingId(null);
    }
  };

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

  return (
    <section
      aria-label="Files"
      className="grid gap-4"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragging(false);
        startUploads(Array.from(e.dataTransfer.files));
      }}
    >
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "bg-muted/30",
        )}
      >
        <Upload className={cn("size-5", dragging ? "text-primary" : "text-muted-foreground")} aria-hidden />
        <p className="text-sm text-muted-foreground">
          {dragging ? "Drop to upload" : "Drag files here, or"}
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          tabIndex={-1}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            if (files.length > 0) startUploads(files);
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
          <Upload aria-hidden /> Upload files
        </Button>
        <p className="text-xs text-muted-foreground">Up to 10 MB each</p>
      </div>

      {uploads.length > 0 && (
        <ul className="grid gap-2" aria-label="Uploads in progress">
          {uploads.map((u) => (
            <li key={u.key} className="flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2">
              {u.error ? (
                <FileIcon mime={u.mime} className="text-destructive" />
              ) : (
                <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
              )}
              <div className="grid min-w-0 flex-1 gap-1">
                <div className="flex min-w-0 items-baseline gap-2">
                  <span className="min-w-0 truncate text-sm">{u.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {u.error ? "Failed" : `${Math.round(u.progress * 100)}%`}
                  </span>
                </div>
                {u.error ? (
                  <p className="text-xs break-words text-destructive">{u.error}</p>
                ) : (
                  <Progress value={u.progress * 100} aria-label={`Uploading ${u.name}`} />
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={u.error ? `Dismiss ${u.name}` : `Cancel upload of ${u.name}`}
                onClick={() => cancel(u)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {visible.length === 0 ? (
        uploads.length === 0 && <p className="py-2 text-center text-sm text-muted-foreground">No files yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border" aria-label="Files">
          {visible.map((a) => {
            const canDelete = isOwner || a.uploader.id === viewerId;
            return (
              <li key={a.id} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <FileIcon mime={a.mime} />
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={downloadHref(a.id)}
                    className="block truncate text-sm font-medium hover:underline"
                    title={`Download ${a.filename}`}
                  >
                    {a.filename}
                  </a>
                  <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                    <span>{formatBytes(a.size)}</span>
                    <span aria-hidden>·</span>
                    <span className="flex min-w-0 items-center gap-1">
                      <UserAvatar user={a.uploader} size="sm" className="size-4 text-[8px]" />
                      <span className="truncate">{a.uploader.id === viewerId ? "You" : a.uploader.name}</span>
                    </span>
                    <span aria-hidden>·</span>
                    <LocalTime date={a.createdAt} />
                    {a.messageId && (
                      <>
                        <span aria-hidden>·</span>
                        <span>in chat</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button asChild variant="ghost" size="icon-sm" aria-label={`Download ${a.filename}`}>
                    <a href={downloadHref(a.id)}>
                      <Download />
                    </a>
                  </Button>
                  {canDelete && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${a.filename}`}
                          disabled={deletingId === a.id}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          {deletingId === a.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent size="sm">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete this file?</AlertDialogTitle>
                          <AlertDialogDescription className="break-words">
                            “{a.filename}” will be removed for everyone in this task
                            {a.messageId ? ", including from the chat" : ""}. This can&apos;t be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction variant="destructive" onClick={() => void remove(a)}>
                            Delete
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
