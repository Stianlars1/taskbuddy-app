"use client";

import {
  CircleAlert,
  CircleDot,
  FileIcon,
  FileWarning,
  ImageIcon,
  ImageOff,
  Paperclip,
  Tag,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { FileKind, StatusTone, TaskView } from "@/lib/task/view";
import { cn } from "@/lib/utils";

import { TaskPanelHead, TaskPanelTitle } from "./task-panel";

// The parts of the task panel that stay read only, and the panel's states when
// there is no task to show. The editable fields are in task-editor.tsx, the
// checklist in task-checklist.tsx; the sections here are replaced one at a
// time as they become editable (the text).

const statusChip: Record<StatusTone, string> = {
  created: "bg-st-created-bg text-st-created-fg",
  progress: "bg-st-progress-bg text-st-progress-fg",
  pending: "bg-st-pending-bg text-st-pending-fg",
  hold: "bg-st-hold-bg text-st-hold-fg",
  done: "bg-st-done-bg text-st-done-fg",
  cancel: "bg-st-cancel-bg text-st-cancel-fg",
  deleted: "bg-st-deleted-bg text-st-deleted-fg",
};
const statusDot: Record<StatusTone, string> = {
  created: "text-st-created",
  progress: "text-st-progress",
  pending: "text-st-pending",
  hold: "text-st-hold",
  done: "text-st-done",
  cancel: "text-st-cancel",
  deleted: "text-st-deleted",
};

export function StatusChip({ status }: { status: TaskView["status"] }) {
  const t = useTranslations();
  if (!status) {
    return (
      <span className="text-[13px] text-muted-foreground">
        {t("TaskPanel.unknownStatus")}
      </span>
    );
  }
  return (
    <span
      data-status={status.code}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full pr-[9px] pl-[7px] text-xs font-medium whitespace-nowrap",
        statusChip[status.tone],
      )}
    >
      <CircleDot
        aria-hidden="true"
        className={cn("size-3.5", statusDot[status.tone])}
      />
      {t(`Board.status.${status.code}`)}
    </span>
  );
}

export function Prop({
  icon: Icon,
  label,
  className,
  children,
}: {
  icon: typeof Tag;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <dt
        className={cn(
          "flex h-9 items-center gap-2 text-[13px] text-muted-foreground",
          className,
        )}
      >
        <Icon aria-hidden="true" className="size-4 flex-none" />
        {label}
      </dt>
      <dd
        className={cn(
          "flex min-h-9 min-w-0 flex-wrap items-center gap-1.5 text-[13px] font-medium",
          className,
        )}
      >
        {children}
      </dd>
    </>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => (
  <span className="font-normal text-muted-foreground">{children}</span>
);

export function Section({
  icon: Icon,
  heading,
  headingId,
  end,
  action,
  children,
}: {
  icon?: typeof Tag;
  heading: string;
  headingId?: string;
  end?: ReactNode;
  /** A control beside the heading, not in it (so not in its name). */
  action?: ReactNode;
  children: ReactNode;
}) {
  const title = (
    <h3
      id={headingId}
      className={cn(
        "flex items-center gap-2 text-sm font-semibold",
        action && "flex-1",
      )}
    >
      {Icon && (
        <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      )}
      {heading}
      {end && (
        <span className="ml-auto text-xs font-medium text-muted-foreground tabular-nums">
          {end}
        </span>
      )}
    </h3>
  );
  return (
    <section className="flex flex-col gap-2.5">
      {action ? (
        <div className="flex items-center gap-2">
          {title}
          {action}
        </div>
      ) : (
        title
      )}
      {children}
    </section>
  );
}

/**
 * The task's text. The read view is the server's sanitised render; with
 * `editor` (task-text.tsx) that takes its place, and `action` (its Edit
 * button) stands beside the heading.
 */
export function Description({
  task,
  headingId,
  action,
  editor,
}: {
  task: TaskView;
  headingId?: string;
  action?: ReactNode;
  editor?: ReactNode;
}) {
  const t = useTranslations("TaskPanel.description");
  const tText = useTranslations("TaskPanel.text");
  const { text } = task;
  const html = text?.kind === "html" && text.hasText ? text.html : null;
  const notShown = text !== null && text.kind !== "html";
  const hasText = task.description !== null || html !== null || notShown;
  const images = task.text?.removedImages ?? 0;
  return (
    <Section heading={t("heading")} headingId={headingId} action={action}>
      {editor ?? (
        <div data-task-text="" className="rich-text">
          {task.description !== null && (
            <p className="whitespace-pre-wrap">{task.description}</p>
          )}
          {html !== null && (
            // Sanitised on the server (src/lib/rich-text/display.ts).
            <div dangerouslySetInnerHTML={{ __html: html }} />
          )}
          {!hasText && <p className="text-muted-foreground">{t("empty")}</p>}
        </div>
      )}
      {notShown && (
        <p
          data-task-text-not-shown=""
          className="flex items-start gap-2 text-sm text-muted-foreground"
        >
          <FileWarning aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          {t(text.kind)}
        </p>
      )}
      {images > 0 && (
        <p
          data-task-text-images=""
          className="flex items-start gap-2 text-xs text-muted-foreground"
        >
          <ImageOff aria-hidden="true" className="mt-px size-3.5 flex-none" />
          {editor
            ? tText("imagesDropped", { count: images })
            : t("imagesRemoved", { count: images })}
        </p>
      )}
    </Section>
  );
}

const fileIcon: Record<FileKind, { colour: string; icon: ReactNode }> = {
  pdf: { colour: "bg-tg-red text-tg-red-foreground", icon: "PDF" },
  image: {
    colour: "bg-tg-blue text-tg-blue-foreground",
    icon: <ImageIcon className="size-4" />,
  },
  file: {
    colour: "bg-tg-grey text-tg-grey-foreground",
    icon: <FileIcon className="size-4" />,
  },
};

export function Attachments({ files }: { files: TaskView["attachments"] }) {
  const t = useTranslations("TaskPanel.attachments");
  return (
    <Section
      icon={Paperclip}
      heading={t("heading")}
      end={files.length > 0 && t("count", { count: files.length })}
    >
      {files.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 max-[420px]:grid-cols-1">
          {files.map((file) => (
            <li
              key={file.id}
              className="flex min-w-0 items-center gap-2.5 rounded-[10px] border border-border bg-surface-2 p-2.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-[34px] flex-none items-center justify-center rounded-lg text-[10px] font-bold tracking-[0.03em]",
                  fileIcon[file.kind].colour,
                )}
              >
                {fileIcon[file.kind].icon}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] font-medium">
                  {file.fileName}
                </span>
                <span className="text-xs text-muted-foreground">
                  {file.size ?? t("unknownSize")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
    </Section>
  );
}

export const bodyClass =
  "flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-7 pt-[22px] pb-7 max-md:gap-[18px] max-md:px-5 max-md:pt-1 max-md:pb-6";

/** No such task for this user on this board. */
export function TaskNotFound() {
  const t = useTranslations("TaskPanel.notFound");
  return (
    <>
      <TaskPanelHead />
      <div className={bodyClass} data-task-missing="">
        <span className="flex size-10 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex flex-col gap-2">
          <TaskPanelTitle>{t("title")}</TaskPanelTitle>
          <p className="text-sm text-muted-foreground">{t("body")}</p>
        </div>
      </div>
    </>
  );
}

/** The API did not give the task. */
export function TaskFailed() {
  const t = useTranslations("TaskPanel.failed");
  const router = useRouter();
  return (
    <>
      <TaskPanelHead />
      <div className={bodyClass} role="alert">
        <div className="flex flex-col gap-2">
          <TaskPanelTitle>{t("title")}</TaskPanelTitle>
          <p className="text-sm text-muted-foreground">{t("body")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => router.refresh()}
        >
          {t("retry")}
        </Button>
      </div>
    </>
  );
}
