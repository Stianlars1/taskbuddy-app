"use client";

import {
  CalendarDays,
  ChevronDown,
  CircleDot,
  SignalHigh,
  Tag,
  UserRound,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode, useId, useRef, useState, useTransition } from "react";
import { enUS, nb } from "react-day-picker/locale";

import { PriorityBars } from "@/components/board/board-card";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { type Priority, priorities } from "@/lib/board/schema";
import { type CalendarDay, dueState, formatFullDay } from "@/lib/date/calendar";
import { dayOfLocalDate, localDateOf } from "@/lib/date/local-date";
import {
  changesBetween,
  editedAfterSave,
  firstDueDay,
  isUnchanged,
  sameField,
  taskFields,
  type TaskValues,
  titleSchema,
} from "@/lib/task/edit";
import type { StatusCode, StatusTone, TaskView } from "@/lib/task/view";
import { cn } from "@/lib/utils";
import { textProblem } from "@/lib/rich-text/editor-text";
import { type SaveTaskResult, saveTaskAction } from "@/server/tasks/actions";

import { TaskChecklist } from "./task-checklist";
import { TagField } from "./task-tags";
import {
  Attachments,
  bodyClass,
  Muted,
  Prop,
  StatusChip,
} from "./task-details";
import { TaskPanelHead, TaskPanelTitle, useUnsavedChanges } from "./task-panel";
import { isTextChanged, type TextEdit, TaskText } from "./task-text";
import { DeleteTaskButton } from "./task-trash";

// The task in the panel, with its title, status, priority, due date and
// assignee and tags editable. Nothing is written until Save: then only the
// fields that changed go to the API, and the status as a move on the board.
// The text is edited in place (task-text.tsx) and saved with the rest. The
// checklist and Delete are written at once (task-checklist.tsx,
// task-trash.tsx).

/** The signed-in user: today the one person a task can be assigned to. */
export type Me = { id: number; initials: string; name: string };

type Message = keyof typeof messageOf;

const messageOf = {
  invalid: "errors.invalid",
  busy: "errors.busy",
  tooLarge: "errors.tooLarge",
  rejected: "errors.rejected",
  notFound: "errors.notFound",
  failed: "errors.failed",
  statusChanged: "errors.statusChanged",
  statusFailed: "errors.statusFailed",
  statusOnlyChanged: "errors.statusOnlyChanged",
  deleteChanged: "errors.deleteChanged",
  deleteFailed: "errors.deleteFailed",
  textTooLong: "errors.textTooLong",
  textInvalid: "errors.textInvalid",
  titleInvalid: "titleInvalid",
} as const;

/**
 * The fields the user has not changed follow `next`, what the server now
 * says; the ones they changed keep their edit.
 */
function follow(
  base: TaskValues,
  edited: TaskValues,
  next: TaskValues,
): TaskValues {
  const result = { ...edited };
  for (const field of taskFields) {
    if (sameField(field, edited, base)) {
      (result as Record<string, unknown>)[field] = next[field];
    }
  }
  return result;
}

const pickClass =
  "inline-flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-[7px] border border-transparent px-2 text-[13px] font-medium hover:border-border-strong hover:bg-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:border-border-strong data-[state=open]:bg-hover max-md:h-11";

function Pick({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & React.ComponentProps<"button">) {
  return (
    <button type="button" aria-label={label} className={pickClass} {...props}>
      {children}
      <ChevronDown
        aria-hidden="true"
        className="size-3.5 flex-none text-muted-foreground"
      />
    </button>
  );
}

function StatusField({
  task,
  statusId,
  onChange,
}: {
  task: TaskView;
  statusId: number | null;
  onChange: (statusId: number) => void;
}) {
  const t = useTranslations();
  // The status chosen, or the task's own when it has no lane (the bin, say).
  const chosen = task.statuses.find((one) => one.statusId === statusId);
  const status: { code: StatusCode; tone: StatusTone } | null =
    chosen ?? (statusId === task.values.statusId ? task.status : null);
  const name = status
    ? t(`Board.status.${status.code}`)
    : t("TaskPanel.unknownStatus");
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Pick
          label={t("TaskPanel.edit.statusOf", { status: name })}
          data-field="status"
        >
          <StatusChip status={status} />
        </Pick>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuRadioGroup
          value={statusId === null ? "" : String(statusId)}
          onValueChange={(value) => onChange(Number(value))}
        >
          {task.statuses.map((one) => (
            <DropdownMenuRadioItem
              key={one.statusId}
              value={String(one.statusId)}
            >
              <StatusChip status={one} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PriorityField({
  priority,
  onChange,
}: {
  priority: Priority | null;
  onChange: (priority: Priority | null) => void;
}) {
  const t = useTranslations("TaskPanel");
  const tLevel = useTranslations("Board.priority");
  const name = priority ? tLevel(priority) : t("noPriority");
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Pick
          label={t("edit.priorityOf", { priority: name })}
          data-field="priority"
        >
          {priority ? (
            <>
              <PriorityBars priority={priority} decorative />
              {name}
            </>
          ) : (
            <Muted>{name}</Muted>
          )}
        </Pick>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        <DropdownMenuRadioGroup
          value={priority ?? "NONE"}
          onValueChange={(value) =>
            onChange(value === "NONE" ? null : (value as Priority))
          }
        >
          <DropdownMenuRadioItem value="NONE">
            {t("noPriority")}
          </DropdownMenuRadioItem>
          {priorities.map((level) => (
            <DropdownMenuRadioItem key={level} value={level}>
              <PriorityBars priority={level} decorative />
              {tLevel(level)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Avatar({ initials }: { initials: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-primary text-[10px] font-semibold tracking-[0.02em] text-primary-foreground"
    >
      {initials || <UserRound className="size-3.5" />}
    </span>
  );
}

function AssigneeField({
  task,
  me,
  assigneeId,
  onChange,
}: {
  task: TaskView;
  me: Me;
  assigneeId: number | null;
  onChange: (assigneeId: number | null) => void;
}) {
  const t = useTranslations("TaskPanel");
  // Today only the user can be assigned. Someone else the task already has
  // stays a choice, so the field can show them.
  const people = [
    me,
    ...(task.assignee && task.assignee.id !== me.id ? [task.assignee] : []),
  ];
  const person = people.find(({ id }) => id === assigneeId) ?? null;
  const name = person ? person.name || t("unnamed") : t("noAssignee");
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Pick
          label={t("edit.assigneeOf", { assignee: name })}
          data-field="assignee"
        >
          {person ? (
            <span className="inline-flex min-w-0 items-center gap-2">
              <Avatar initials={person.initials} />
              <span className="truncate">{name}</span>
            </span>
          ) : (
            <Muted>{name}</Muted>
          )}
        </Pick>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuRadioGroup
          value={assigneeId === null ? "NONE" : String(assigneeId)}
          onValueChange={(value) =>
            onChange(value === "NONE" ? null : Number(value))
          }
        >
          {people.map((one) => (
            <DropdownMenuRadioItem key={one.id} value={String(one.id)}>
              <Avatar initials={one.initials} />
              {one.id === me.id
                ? t("edit.you", { name: one.name || t("unnamed") })
                : one.name || t("unnamed")}
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuRadioItem value="NONE">
            {t("noAssignee")}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const dayPickerLocales = { nb, en: enUS } as const;

function DueField({
  task,
  dueDate,
  done,
  today,
  locale,
  onChange,
}: {
  task: TaskView;
  dueDate: CalendarDay | null;
  /** A done task is never late. */
  done: boolean;
  today: CalendarDay;
  locale: string;
  onChange: (dueDate: CalendarDay | null) => void;
}) {
  const t = useTranslations("TaskPanel");
  const [open, setOpen] = useState(false);
  const hintId = useId();
  // The saved day as the server wrote it (so the first render is the
  // server's); a day picked here is written in the browser.
  const due =
    dueDate === null
      ? null
      : // The server's day, unless the status edited to or from Done says
        // otherwise about being late.
        dueDate === task.values.dueDate &&
          task.due &&
          (task.due.state === "done") === done
        ? task.due
        : {
            day: dueDate,
            label: formatFullDay(dueDate, locale),
            state: done ? ("done" as const) : dueState(dueDate, today),
          };
  const text = !due
    ? t("noDue")
    : due.state === "today"
      ? t("due.today", { date: due.label })
      : due.state === "overdue"
        ? t("due.overdue", { date: due.label })
        : t("due.date", { date: due.label });

  return (
    <>
      <span
        data-due={due?.state ?? "none"}
        className={cn(
          "inline-flex h-8 items-stretch overflow-hidden rounded-[7px] border max-md:h-11",
          due
            ? "border-border-strong bg-surface"
            : "border-dashed border-input",
          due?.state === "today" &&
            "border-warning-text/45 bg-warning-tint text-warning-text",
          due?.state === "overdue" &&
            "border-destructive/45 bg-destructive-tint text-destructive",
        )}
      >
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={
                due ? t("edit.dueOf", { date: text }) : t("edit.addDue")
              }
              aria-describedby={due ? hintId : undefined}
              data-field="due"
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 text-[13px] font-medium hover:bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                !due && "font-normal text-muted-foreground",
              )}
            >
              <CalendarDays aria-hidden="true" className="size-3.5" />
              {due ? text : t("edit.addDue")}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-auto p-0"
            aria-label={t("edit.pickDue")}
          >
            <Calendar
              mode="single"
              required
              selected={dueDate === null ? undefined : localDateOf(dueDate)}
              defaultMonth={localDateOf(dueDate ?? today)}
              onSelect={(date) => {
                onChange(dayOfLocalDate(date));
                setOpen(false);
              }}
              // The board's today (one time zone for every user, for now).
              today={localDateOf(today)}
              startMonth={localDateOf(firstDueDay)}
              disabled={{ before: localDateOf(firstDueDay) }}
              weekStartsOn={1}
              locale={
                dayPickerLocales[locale as keyof typeof dayPickerLocales] ??
                enUS
              }
            />
          </PopoverContent>
        </Popover>
        {due && (
          <button
            type="button"
            aria-label={t("edit.removeDue")}
            title={t("edit.removeDue")}
            data-field="due-remove"
            onClick={() => onChange(null)}
            className="inline-flex w-[30px] items-center justify-center border-l border-inherit hover:bg-destructive-tint hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:w-11"
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </span>
      {due && (
        <span id={hintId} className="text-xs text-muted-foreground">
          {t("edit.removeDueHint")}
        </span>
      )}
    </>
  );
}

/** What a save gave, as the form shows it. */
function messageFor(result: SaveTaskResult): Message | null {
  switch (result.status) {
    case "saved":
      return null;
    case "statusNotSaved":
      // Only the status was to be saved: there are no other changes to name.
      if (Object.keys(result.saved).length === 0) {
        return result.reason === "changed" ? "statusOnlyChanged" : "failed";
      }
      return result.reason === "changed" ? "statusChanged" : "statusFailed";
    default:
      return result.status;
  }
}

/** The task in the panel, with its fields editable behind Save and Cancel. */
export function TaskEditor({
  task,
  boardId,
  me,
  today,
  locale,
}: {
  task: TaskView;
  boardId: string;
  me: Me;
  today: CalendarDay;
  locale: string;
}) {
  const t = useTranslations();
  const tEdit = useTranslations("TaskPanel.edit");
  // `base` is the task as saved, `edited` as the form has it. When the server
  // sends the task again (after a save, or a refresh), the fields not edited
  // follow it.
  const [base, setBase] = useState(task.values);
  const [edited, setEdited] = useState(task.values);
  const [given, setGiven] = useState(task.values);
  if (given !== task.values) {
    setGiven(task.values);
    setEdited(follow(base, edited, task.values));
    setBase(task.values);
  }
  const [message, setMessage] = useState<Message | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, startSaving] = useTransition();
  const title = useRef<HTMLTextAreaElement>(null);
  const messageId = useId();

  // The text, while it is edited: apart from the other fields, as the editor
  // has its own HTML (an unchanged text is the HTML it started with).
  const [text, setText] = useState<TextEdit | null>(null);
  const textChanged = isTextChanged(text);

  const dirty = !isUnchanged(base, edited) || textChanged;
  const { discardAndClose } = useUnsavedChanges(dirty);

  function change(values: Partial<TaskValues>) {
    setEdited((current) => ({ ...current, ...values }));
    setMessage(null);
    setSaved(false);
  }

  function save() {
    if (saving || !dirty) return;
    const { changes, statusId } = changesBetween(base, edited);
    // Only a title that is changed is checked: one the old app stored (too
    // long, say) does not stop the other fields from being saved.
    if (
      changes.title !== undefined &&
      !titleSchema.safeParse(changes.title).success
    ) {
      setMessage("titleInvalid");
      title.current?.focus();
      return;
    }
    // The text goes only when it changed: as the editor has it, or null when
    // it holds no text. The old plain description is in it now, so that is
    // removed beside it (the API's rule for folding it in).
    const sentText = textChanged ? text.state : null;
    if (sentText) {
      const problem =
        sentText.content === null ? null : textProblem(sentText.content);
      if (problem) {
        setMessage(problem);
        title.current?.form
          ?.querySelector<HTMLElement>("[data-task-text-editor]")
          ?.focus();
        return;
      }
      changes.content = sentText.content;
      if (task.description !== null) changes.description = null;
    }
    const sent = edited;
    startSaving(async () => {
      let result: SaveTaskResult;
      try {
        result = await saveTaskAction(
          {
            taskId: task.id,
            boardId,
            changes,
            ...(statusId === undefined ? {} : { statusId }),
          },
          locale,
        );
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action: not saved, as far as
        // the form knows; sending the same again is safe.
        unstable_rethrow(error);
        console.error("Saving a task failed.", error);
        result = { status: "failed" };
      }
      if (result.status === "saved" || result.status === "statusNotSaved") {
        // What is saved now: those fields take the server's values (a title
        // trimmed, say); a field changed during the save, and a status that
        // was not saved, stay edited.
        const now = { ...base, ...result.saved };
        const saved = result.saved;
        const statusSaved = result.status === "saved";
        setBase(now);
        setEdited((current) =>
          editedAfterSave(current, sent, now, saved, statusSaved),
        );
        // A text saved as it still is goes back to the read view, which
        // shows it as saved; one changed during the save stays open.
        if (sentText) {
          setText((current) =>
            current?.state?.html === sentText.html
              ? null
              : current && { ...current, start: sentText.html },
          );
        }
      }
      setMessage(messageFor(result));
      setSaved(result.status === "saved");
    });
  }

  const statusName = task.status
    ? t(`Board.status.${task.status.code}`)
    : t("TaskPanel.unknownStatus");
  const statusCode =
    task.statuses.find(({ statusId }) => statusId === edited.statusId)?.code ??
    task.status?.code;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      data-task-form=""
    >
      <TaskPanelHead>
        <p className="truncate text-sm text-muted-foreground max-md:hidden">
          {task.boardName} <span className="mx-0.5 text-border-strong">/</span>{" "}
          {statusName}
        </p>
        <span className="md:hidden">
          <StatusChip status={task.status} />
        </span>
        {task.status?.code !== "DELETED" && (
          <DeleteTaskButton
            task={task}
            boardId={boardId}
            lane={task.status ? statusName : null}
            locale={locale}
            onProblem={(problem) =>
              setMessage(
                problem === "notFound"
                  ? "notFound"
                  : problem === "changed"
                    ? "deleteChanged"
                    : "deleteFailed",
              )
            }
          />
        )}
      </TaskPanelHead>
      <div className={bodyClass}>
        {/* The panel's name, as saved: the field below is what is edited. */}
        <TaskPanelTitle className="sr-only">{task.title}</TaskPanelTitle>
        <textarea
          ref={title}
          aria-label={tEdit("title")}
          aria-invalid={message === "titleInvalid" || undefined}
          aria-describedby={message === "titleInvalid" ? messageId : undefined}
          rows={1}
          value={edited.title}
          onChange={(event) =>
            // One line: a pasted line break becomes a space.
            change({ title: event.target.value.replace(/[\r\n]+/g, " ") })
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="-mx-2 -my-1 field-sizing-content resize-none rounded-lg border border-transparent bg-transparent px-2 py-1 text-2xl/8 font-semibold tracking-[-0.015em] wrap-anywhere text-foreground outline-none hover:border-border-strong focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive max-md:text-[22px]/[30px]"
        />
        <dl className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 max-md:grid-cols-[104px_minmax(0,1fr)]">
          <Prop icon={CircleDot} label={t("TaskPanel.props.status")}>
            <StatusField
              task={task}
              statusId={edited.statusId}
              onChange={(statusId) => change({ statusId })}
            />
          </Prop>
          <Prop icon={SignalHigh} label={t("TaskPanel.props.priority")}>
            <PriorityField
              priority={edited.priority}
              onChange={(priority) => change({ priority })}
            />
          </Prop>
          <Prop icon={CalendarDays} label={t("TaskPanel.props.due")}>
            <DueField
              task={task}
              dueDate={edited.dueDate}
              done={statusCode === "COMPLETED"}
              today={today}
              locale={locale}
              onChange={(dueDate) => change({ dueDate })}
            />
          </Prop>
          <Prop icon={Tag} label={t("TaskPanel.props.tags")}>
            <TagField
              tags={edited.tags}
              saved={task.tags}
              locale={locale}
              onChange={(tags) => change({ tags })}
            />
          </Prop>
          <Prop icon={UserRound} label={t("TaskPanel.props.assignee")}>
            <AssigneeField
              task={task}
              me={me}
              assigneeId={edited.assigneeId}
              onChange={(assigneeId) => change({ assigneeId })}
            />
          </Prop>
        </dl>
        <TaskText
          task={task}
          edit={text}
          onEdit={(source) => setText({ source, start: null, state: null })}
          onStart={(state) =>
            setText(
              (current) => current && { ...current, start: state.html, state },
            )
          }
          onChange={(state) => {
            setText((current) => current && { ...current, state });
            setMessage(null);
            setSaved(false);
          }}
        />
        <TaskChecklist
          taskId={task.id}
          checklist={task.checklist}
          locale={locale}
        />
        <Attachments files={task.attachments} />
      </div>
      <div className="flex flex-none flex-col gap-2 border-t border-border bg-surface px-5 py-3 max-md:px-4 max-md:pb-6">
        {message && (
          <p
            id={messageId}
            role="alert"
            data-save-error={message}
            className="text-[13px] text-destructive"
          >
            {tEdit(messageOf[message])}
          </p>
        )}
        <div className="flex items-center gap-2 max-md:grid max-md:grid-cols-2 max-md:gap-2.5">
          <p
            role="status"
            className="flex items-center gap-2 text-[13px] text-muted-foreground max-md:col-span-2 max-md:empty:hidden"
          >
            {dirty ? (
              <>
                <i
                  aria-hidden="true"
                  className="size-2 rounded-full bg-st-pending"
                />
                {tEdit("unsaved")}
              </>
            ) : (
              saved && tEdit("saved")
            )}
          </p>
          <Button
            type="button"
            variant="ghost"
            className="ml-auto max-md:ml-0 max-md:h-12 max-md:border max-md:border-border-strong max-md:text-[15px]"
            onClick={discardAndClose}
          >
            {tEdit("cancel")}
          </Button>
          <Button
            type="submit"
            disabled={!dirty || saving}
            className="max-md:h-12 max-md:text-[15px]"
          >
            {saving && <Spinner aria-hidden="true" />}
            {saving ? tEdit("saving") : tEdit("save")}
          </Button>
        </div>
      </div>
    </form>
  );
}
