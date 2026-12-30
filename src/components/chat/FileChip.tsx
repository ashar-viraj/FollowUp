import type * as React from "react";
import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AttachmentDTO } from "@/server/services/types";
import { formatBytes } from "./format";

export type FileKind = "image" | "video" | "audio" | "text" | "sheet" | "archive" | "code" | "other";

export function fileKind(mime: string): FileKind {
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (m.includes("sheet") || m.includes("excel") || m === "text/csv") return "sheet";
  if (m.includes("json") || m.includes("javascript") || m.includes("xml") || m.includes("typescript")) return "code";
  if (m === "application/pdf" || m.startsWith("text/") || m.includes("word") || m.includes("rtf")) return "text";
  if (m.includes("zip") || m.includes("tar") || m.includes("compressed") || m.includes("7z") || m.includes("rar")) {
    return "archive";
  }
  return "other";
}

/** A lucide icon matching a MIME type. */
export function FileIcon({ mime, className }: { mime: string; className?: string }): React.JSX.Element {
  const props = { className: cn("size-4 shrink-0 text-muted-foreground", className), "aria-hidden": true } as const;
  switch (fileKind(mime)) {
    case "image":
      return <FileImage {...props} />;
    case "video":
      return <FileVideo {...props} />;
    case "audio":
      return <FileAudio {...props} />;
    case "text":
      return <FileText {...props} />;
    case "sheet":
      return <FileSpreadsheet {...props} />;
    case "archive":
      return <FileArchive {...props} />;
    case "code":
      return <FileCode {...props} />;
    default:
      return <File {...props} />;
  }
}

export function downloadHref(attachmentId: string): string {
  return `/api/attachments/${encodeURIComponent(attachmentId)}/download`;
}

/** A compact file link (icon, name, size) that downloads the attachment. */
export function FileChip({
  attachment,
  className,
}: {
  attachment: Pick<AttachmentDTO, "id" | "filename" | "mime" | "size">;
  className?: string;
}): React.JSX.Element {
  return (
    <a
      href={downloadHref(attachment.id)}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-sm transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
      title={`Download ${attachment.filename}`}
    >
      <FileIcon mime={attachment.mime} />
      <span className="min-w-0 truncate font-medium">{attachment.filename}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(attachment.size)}</span>
    </a>
  );
}
