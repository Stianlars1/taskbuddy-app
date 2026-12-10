"use client";

import {
  CalendarDays,
  Check,
  CircleAlert,
  CircleDot,
  FileIcon,
  FileWarning,
  ImageIcon,
  ImageOff,
  ListChecks,
  Paperclip,
  SignalHigh,
  Tag,
  UserRound,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { PriorityBars, tagColour } from "@/components/board/board-card";
import { Button } from "@/components/ui/button";
import type { FileKind, StatusTone, TaskView } from "@/lib/task/view";
import { cn } from "@/lib/utils";

import { TaskPanelHead, TaskPanelTitle } from "./task-panel";

// The task in the panel, read only. Each section is its own component, so the
// pieces that make them editable (APP-2 to APP-5) can replace one at a time.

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

function StatusChip({ status }: { status: TaskView["status"] }) {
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

function Prop({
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

const Muted = ({ children }: { children: ReactNode }) => (
  <span className="font-normal text-muted-foreground">{children}</span>
);

function Due({ due }: { due: TaskView["due"] }) {
  const t = useTranslations("TaskPanel");
  if (!due) return <Muted>{t("noDue")}</Muted>;
  const text =
    due.state === "today"
      ? t("due.today", { date: due.label })
      : due.state === "overdue"
        ? t("due.overdue", { date: due.label })
        : t("due.date", { date: due.label });
  return (
    <span
      data-due={due.state}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border-strong bg-surface px-2.5",
        due.state === "today" &&
          "border-warning-text/45 bg-warning-tint text-warning-text",
        due.state === "overdue" &&
          "border-destructive/45 bg-destructive-tint text-destructive",
      )}
    >
      <CalendarDays aria-hidden="true" className="size-3.5" />
      {text}
    </span>
  );
}

function Properties({ task }: { task: TaskView }) {
  const t = useTranslations("TaskPanel");
  const tLevel = useTranslations("Board.priority");
  return (
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 max-md:grid-cols-[104px_minmax(0,1fr)]">
      {/* On a phone the status is in the panel's head, as the design has it. */}
      <Prop
        icon={CircleDot}
        label={t("props.status")}
        className="max-md:hidden"
      >
        <StatusChip status={task.status} />
      </Prop>
      <Prop icon={SignalHigh} label={t("props.priority")}>
        {task.priority ? (
          <>
            <PriorityBars priority={task.priority} decorative />
            {tLevel(task.priority)}
          </>
        ) : (
          <Muted>{t("noPriority")}</Muted>
        )}
      </Prop>
      <Prop icon={CalendarDays} label={t("props.due")}>
        <Due due={task.due} />
      </Prop>
      <Prop icon={Tag} label={t("props.tags")}>
        {task.tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1">
            {task.tags.map((tag) => (
              <li
                key={tag.id}
                className={cn(
                  "inline-flex h-5 items-center rounded-full px-2 text-xs/5 font-medium whitespace-nowrap",
                  tagColour[tag.tone],
                )}
              >
                {tag.name}
              </li>
            ))}
          </ul>
        ) : (
          <Muted>{t("noTags")}</Muted>
        )}
      </Prop>
      <Prop icon={UserRound} label={t("props.assignee")}>
        {task.assignee ? (
          <span className="inline-flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-primary text-[10px] font-semibold tracking-[0.02em] text-primary-foreground"
            >
              {task.assignee.initials || <UserRound className="size-3.5" />}
            </span>
            <span className="truncate">
              {task.assignee.name || <Muted>{t("unnamed")}</Muted>}
            </span>
          </span>
        ) : (
          <Muted>{t("noAssignee")}</Muted>
        )}
      </Prop>
    </dl>
  );
}

function Section({
  icon: Icon,
  heading,
  end,
  children,
}: {
  icon?: typeof Tag;
  heading: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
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
      {children}
    </section>
  );
}

function Description({ task }: { task: TaskView }) {
  const t = useTranslations("TaskPanel.description");
  const { text } = task;
  const html = text?.kind === "html" && text.hasText ? text.html : null;
  const notShown = text !== null && text.kind !== "html";
  const hasText = task.description !== null || html !== null || notShown;
  return (
    <Section heading={t("heading")}>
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
      {notShown && (
        <p
          data-task-text-not-shown=""
          className="flex items-start gap-2 text-sm text-muted-foreground"
        >
          <FileWarning aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          {t(text.kind)}
        </p>
      )}
      {task.text && task.text.removedImages > 0 && (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <ImageOff aria-hidden="true" className="mt-px size-3.5 flex-none" />
          {t("imagesRemoved", { count: task.text.removedImages })}
        </p>
      )}
    </Section>
  );
}

function Checklist({ checklist }: { checklist: TaskView["checklist"] }) {
  const t = useTranslations("TaskPanel.checklist");
  const { done, total, items } = checklist;
  return (
    <Section
      icon={ListChecks}
      heading={t("heading")}
      end={
        total > 0 && (
          <>
            <span aria-hidden="true">{t("count", { done, total })}</span>
            <span className="sr-only">{t("progress", { done, total })}</span>
          </>
        )
      }
    >
      {total > 0 ? (
        <>
          <div
            aria-hidden="true"
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <i
              className="block h-full rounded-full bg-primary"
              style={{ width: `${(done / total) * 100}%` }}
            />
          </div>
          <ul className="flex flex-col">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex min-h-9 items-center gap-2.5 text-sm max-md:min-h-11"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-[18px] flex-none items-center justify-center rounded-[5px] border-[1.5px] border-input",
                    item.done &&
                      "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {item.done && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span
                  className={cn(
                    "min-w-0 wrap-anywhere",
                    item.done && "text-muted-foreground line-through",
                  )}
                >
                  {item.text}
                </span>
                <span className="sr-only">
                  {item.done ? t("done") : t("notDone")}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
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

function Attachments({ files }: { files: TaskView["attachments"] }) {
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

const bodyClass =
  "flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-7 pt-[22px] pb-7 max-md:gap-[18px] max-md:px-5 max-md:pt-1 max-md:pb-6";

/** The task, read only. */
export function TaskDetails({ task }: { task: TaskView }) {
  const t = useTranslations();
  const status = task.status
    ? t(`Board.status.${task.status.code}`)
    : t("TaskPanel.unknownStatus");
  return (
    <>
      <TaskPanelHead>
        <p className="truncate text-sm text-muted-foreground max-md:hidden">
          {task.boardName} <span className="mx-0.5 text-border-strong">/</span>{" "}
          {status}
        </p>
        <span className="md:hidden">
          <StatusChip status={task.status} />
        </span>
      </TaskPanelHead>
      <div className={bodyClass}>
        <TaskPanelTitle>{task.title}</TaskPanelTitle>
        <Properties task={task} />
        <Description task={task} />
        <Checklist checklist={task.checklist} />
        <Attachments files={task.attachments} />
      </div>
    </>
  );
}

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
