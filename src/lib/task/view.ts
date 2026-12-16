import {
  lanesOf,
  type LaneTone,
  shownStatuses,
  type TagTone,
  tagTone,
} from "@/lib/board/columns";
import type { Board } from "@/lib/board/schema";
import {
  type CalendarDay,
  type DueState,
  dueState,
  formatFullDay,
} from "@/lib/date/calendar";
import type { DisplayText } from "@/lib/rich-text/display";

import { type TaskValues, taskValuesOf } from "./edit";
import type { Attachment, Task } from "./schema";

// A task as the panel shows it. As with the board's cards, what depends on
// today, the language or the ICU data is settled on the server, so the browser
// renders exactly what the server did.

/** Every status the API has: a task can be one the board has no lane for. */
export const statusCodes = [
  ...shownStatuses.map(({ code }) => code),
  "CANCELLED",
  "DELETED",
] as const;
export type StatusCode = (typeof statusCodes)[number];
export type StatusTone = LaneTone | "cancel" | "deleted";

const toneOf: Record<StatusCode, StatusTone> = {
  ...Object.fromEntries(shownStatuses.map(({ code, tone }) => [code, tone])),
  CANCELLED: "cancel",
  DELETED: "deleted",
} as Record<StatusCode, StatusTone>;

export type FileKind = "pdf" | "image" | "file";

export type TaskView = Pick<
  Task,
  "id" | "title" | "priority" | "assignee" | "checklist"
> & {
  boardName: string;
  /** Null when the board does not know the task's status. */
  status: { code: StatusCode; tone: StatusTone } | null;
  due: { day: CalendarDay; label: string; state: DueState | "done" } | null;
  tags: { id: number; name: string; tone: TagTone }[];
  /** The old app's plain text, or null when there is none. */
  description: string | null;
  /** The rich text, sanitised; null when there is none. */
  text: DisplayText | null;
  attachments: {
    id: number;
    fileName: string;
    kind: FileKind;
    /** "214 kB", or null when the size is not known. */
    size: string | null;
  }[];
  /** The fields the panel edits, as the task has them. */
  values: TaskValues;
  /** What the status can be set to: the board's lanes, in their order. */
  statuses: { statusId: number; code: StatusCode; tone: StatusTone }[];
};

function statusOf(
  task: Pick<Task, "statusId">,
  board: Pick<Board, "columns">,
): TaskView["status"] {
  const code = board.columns.find(({ statusId }) => statusId === task.statusId)
    ?.code as StatusCode | undefined;
  return code && statusCodes.includes(code)
    ? { code, tone: toneOf[code] }
    : null;
}

export function fileKind({ mimeType }: Pick<Attachment, "mimeType">): FileKind {
  const type = mimeType.trim().toLowerCase();
  if (type === "application/pdf") return "pdf";
  return type.startsWith("image/") ? "image" : "file";
}

/** A file's size as people read it: "512 B", "214 kB", "1,2 MB" (base 1000). */
export function formatFileSize(bytes: number, locale: string): string {
  const [unit, value, digits] =
    bytes < 1000
      ? (["byte", bytes, 0] as const)
      : bytes < 1_000_000
        ? (["kilobyte", bytes / 1000, 0] as const)
        : bytes < 1_000_000_000
          ? (["megabyte", bytes / 1_000_000, 1] as const)
          : (["gigabyte", bytes / 1_000_000_000, 1] as const);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: digits,
  }).format(value);
}

export function taskView(
  task: Task,
  board: Pick<Board, "name" | "columns">,
  {
    today,
    locale,
    text,
  }: { today: CalendarDay; locale: string; text: DisplayText | null },
): TaskView {
  const status = statusOf(task, board);
  const description = task.description?.trim() ? task.description : null;
  return {
    id: task.id,
    title: task.title,
    boardName: board.name,
    status,
    priority: task.priority,
    due: task.dueDate
      ? {
          day: task.dueDate,
          label: formatFullDay(task.dueDate, locale),
          // A done task is never late, as on the board.
          state:
            status?.code === "COMPLETED"
              ? "done"
              : dueState(task.dueDate, today),
        }
      : null,
    tags: task.tags.map(({ id, name, color }) => ({
      id,
      name,
      tone: tagTone(name, color),
    })),
    assignee: task.assignee,
    description,
    text,
    checklist: task.checklist,
    attachments: task.attachments.map((file) => ({
      id: file.id,
      fileName: file.fileName,
      kind: fileKind(file),
      size: file.size === null ? null : formatFileSize(file.size, locale),
    })),
    values: taskValuesOf(task),
    statuses: lanesOf(board).map(({ statusId, code, tone }) => ({
      statusId,
      code,
      tone,
    })),
  };
}
