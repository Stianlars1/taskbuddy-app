"use client";

import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ListChecks, Pencil, Plus, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Spinner } from "@/components/ui/spinner";
import {
  applyChange,
  type ChecklistChange,
  type ChecklistItem,
  countsOf,
  itemTextSchema,
  maxItemLength,
  maxItems,
  type ShownItem,
} from "@/lib/task/checklist";
import { cn } from "@/lib/utils";
import {
  changeChecklistAction,
  type ChecklistResult,
} from "@/server/tasks/checklist-actions";

import { Section } from "./task-details";

// The task's checklist in the panel. Every change is written at once, not
// behind the panel's Save: it is not part of the form, so it never makes the
// form "unsaved", and the fields being edited keep their edits when the page
// is read again after it. The list shows a change at once; the writes go one
// after another, and the API's answer (the whole list) is what stays.
//
// It sits inside the panel's <form>: every button here is type="button", and
// Enter in its fields is taken here, so it never submits the form.

type Problem = Exclude<ChecklistResult["status"], "saved">;

/** A change on its way, with the id an added item has until the API's. */
type Write = { change: ChecklistChange; newId: number };

const iconButton =
  "inline-flex size-7 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 max-md:size-11";

/** Takes Enter, so the form around does not see it. */
function enterOnly(event: KeyboardEvent, then: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  then();
}

/** The item's text, being changed: Enter or leaving saves, Escape does not. */
function RenameField({
  item,
  onRename,
  onStop,
}: {
  item: ShownItem;
  /** False when the text cannot be saved: Enter then keeps the field. */
  onRename: (text: string) => boolean;
  /** `refocus`: from the keyboard, so the focus goes back to the item. */
  onStop: (refocus: boolean) => void;
}) {
  const t = useTranslations("TaskPanel.checklist");
  const [draft, setDraft] = useState(item.text);
  const field = useRef<HTMLInputElement>(null);
  // Asked for by its button: it takes the focus as it opens.
  useEffect(() => field.current?.focus(), []);
  // Escape, or Enter that saved: the blur that follows saves nothing.
  const finished = useRef(false);

  function finish(save: boolean, refocus: boolean) {
    if (finished.current) return;
    if (save && draft.trim() !== item.text && !onRename(draft) && refocus) {
      // Enter on a text that cannot be saved: what was typed stays, to fix.
      return;
    }
    finished.current = true;
    onStop(refocus);
  }

  return (
    <input
      ref={field}
      data-own-escape=""
      aria-label={t("renameLabel", { item: item.text })}
      value={draft}
      maxLength={maxItemLength * 2}
      onChange={(event) =>
        setDraft(event.target.value.replace(/[\r\n]+/g, " "))
      }
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          finish(false, true);
        }
        enterOnly(event, () => finish(true, true));
      }}
      onBlur={() => finish(true, false)}
      className="h-8 min-w-0 flex-1 rounded-md border border-ring bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:h-11"
    />
  );
}

function Row({
  item,
  editing,
  onTick,
  onEdit,
  onRename,
  onStopEditing,
  onRemove,
}: {
  item: ShownItem;
  editing: boolean;
  onTick: (done: boolean) => void;
  onEdit: () => void;
  onRename: (text: string) => boolean;
  onStopEditing: (refocus: boolean) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("TaskPanel.checklist");
  const pending = item.pending === true;
  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    disabled: pending || editing,
    attributes: { roleDescription: t("drag.roleDescription") },
  });
  return (
    <li
      ref={setNodeRef}
      data-item-id={pending ? undefined : item.id}
      aria-busy={pending || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "group flex min-h-9 items-center gap-1.5 rounded-lg bg-surface text-sm max-md:min-h-11",
        isDragging && "relative z-10 shadow-lift ring-2 ring-ring/40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("move", { item: item.text })}
        // While it is held, Escape puts it back and leaves the panel open.
        data-own-escape={active?.id === item.id ? "" : undefined}
        disabled={pending || editing}
        className={cn(iconButton, "cursor-grab touch-none")}
      >
        <GripVertical aria-hidden="true" className="size-4" />
      </button>
      {pending ? (
        <Spinner
          aria-hidden="true"
          className="size-[18px] flex-none text-muted-foreground"
        />
      ) : (
        // The label is the box's larger target; its name is the item's text.
        <label className="flex size-7 flex-none cursor-pointer items-center justify-center max-md:size-11">
          <input
            type="checkbox"
            checked={item.done}
            aria-label={item.text}
            onChange={(event) => onTick(event.target.checked)}
            onKeyDown={(event) => enterOnly(event, () => {})}
            className="size-[18px] cursor-pointer accent-primary"
          />
        </label>
      )}
      {editing ? (
        <RenameField item={item} onRename={onRename} onStop={onStopEditing} />
      ) : (
        <span
          onClick={pending ? undefined : onEdit}
          className={cn(
            "min-w-0 flex-1 cursor-text py-1.5 wrap-anywhere",
            item.done && "text-muted-foreground line-through",
            pending && "cursor-default text-muted-foreground",
          )}
        >
          {item.text}
        </span>
      )}
      {!editing && (
        <span className="flex flex-none items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            data-rename=""
            aria-label={t("rename", { item: item.text })}
            title={t("rename", { item: item.text })}
            disabled={pending}
            onClick={onEdit}
            className={iconButton}
          >
            <Pencil aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t("delete", { item: item.text })}
            title={t("delete", { item: item.text })}
            disabled={pending}
            onClick={onRemove}
            className={cn(
              iconButton,
              "hover:bg-destructive-tint hover:text-destructive",
            )}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </button>
        </span>
      )}
    </li>
  );
}

/** The checklist, changed in place. */
export function TaskChecklist({
  taskId,
  checklist,
  locale,
}: {
  taskId: number;
  checklist: { items: ChecklistItem[] };
  locale: string;
}) {
  const t = useTranslations("TaskPanel.checklist");
  // The list as the API last gave it: in the task the page read, or in the
  // answer to a write. The page's is taken only while nothing is on its way:
  // a read made before a write ended does not hold it yet.
  const [saved, setSaved] = useState(checklist.items);
  const [writes, setWrites] = useState<Write[]>([]);
  const [given, setGiven] = useState(checklist.items);
  if (given !== checklist.items) {
    setGiven(checklist.items);
    if (writes.length === 0) setSaved(checklist.items);
  }
  const items = writes.reduce<ShownItem[]>(
    (list, { change, newId }) => applyChange(list, change, newId),
    saved,
  );
  const { done, total } = countsOf(items);
  const full = total >= maxItems;

  const [problem, setProblem] = useState<Problem | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const addField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hintId = useId();
  const fullId = useId();
  // The drag's spoken texts go in here, inside the panel: the panel hides the
  // rest of the page from screen readers while it is open.
  const [spokenIn, setSpokenIn] = useState<HTMLElement | null>(null);
  const contextId = useId();
  // The writes go one after another, in the order they were made.
  const queue = useRef(Promise.resolve());
  const lastNewId = useRef(0);

  // Where the focus goes once the list is drawn again: an item's control, or
  // the field that adds.
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    const selector = focusNext.current;
    if (selector === null) return;
    focusNext.current = null;
    const target = list.current?.parentElement?.querySelector(selector);
    (target instanceof HTMLElement ? target : addField.current)?.focus();
  });

  function write(change: ChecklistChange) {
    lastNewId.current -= 1;
    const entry: Write = { change, newId: lastNewId.current };
    setWrites((current) => [...current, entry]);
    setProblem(null);
    const next = queue.current.then(async () => {
      try {
        let result: ChecklistResult;
        try {
          result = await changeChecklistAction({ taskId, change }, locale);
        } catch (error) {
          // A redirect (to sign-in) is no answer: it is thrown on, past the
          // catch below, which only keeps the queue going. Anything else,
          // such as no network or a server that no longer knows the action:
          // not written, as far as the list knows.
          unstable_rethrow(error);
          console.error("Changing a checklist failed.", error);
          result = { status: "failed" };
        }
        if (result.status === "saved") setSaved(result.items);
        else setProblem(result.status);
      } finally {
        setWrites((current) => current.filter((one) => one !== entry));
      }
    });
    // Whatever this write threw (a redirect included, which Next follows
    // itself), the ones after it still go.
    queue.current = next.catch((error: unknown) => {
      console.error("A checklist write stopped.", error);
    });
  }

  function add() {
    const parsed = itemTextSchema.safeParse(draft);
    // An empty field adds nothing, and says nothing.
    if (!draft.trim()) return;
    if (!parsed.success) return setProblem("invalid");
    if (full) return setProblem("full");
    write({ kind: "add", text: parsed.data });
    setDraft("");
  }

  function rename(item: ShownItem, text: string): boolean {
    const parsed = itemTextSchema.safeParse(text);
    if (!parsed.success) {
      setProblem("invalid");
      return false;
    }
    write({ kind: "rename", itemId: item.id, text: parsed.data });
    return true;
  }

  function remove(item: ShownItem, at: number) {
    // The focus goes to the item that takes its place, or the one above.
    const next = items[at + 1] ?? items[at - 1];
    focusNext.current =
      next && !next.pending
        ? `[data-item-id="${next.id}"] input[type="checkbox"]`
        : "[data-add-item]";
    write({ kind: "remove", itemId: item.id });
  }

  const sensors = useSensors(
    // A click is not a drag: the pointer has to move first.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const index = items.findIndex(({ id }) => id === over.id);
    if (index < 0) return;
    write({ kind: "move", itemId: Number(active.id), index });
  }

  /** The item and its place, as said while it is moved. */
  function spoken(id: string | number, overId?: string | number) {
    const item = items.find((one) => one.id === id);
    const at = items.findIndex((one) => one.id === (overId ?? id));
    if (!item || at < 0) return null;
    return { item: item.text, place: at + 1, count: items.length };
  }
  // Whether the held item has been over anything but its own place.
  const heldOverOther = useRef(false);
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      heldOverOther.current = false;
      const at = spoken(active.id);
      return at ? t("drag.picked", at) : undefined;
    },
    onDragOver: ({ active, over }) => {
      // Picked up, it is over itself: "picked up" says it all.
      if (over?.id === active.id && !heldOverOther.current) return undefined;
      heldOverOther.current = true;
      const at = over ? spoken(active.id, over.id) : null;
      return at ? t("drag.over", at) : undefined;
    },
    onDragEnd: ({ active, over }) => {
      const at = over ? spoken(active.id, over.id) : null;
      return at ? t("drag.dropped", at) : undefined;
    },
    onDragCancel: ({ active }) => {
      const item = items.find((one) => one.id === active.id);
      return item ? t("drag.cancelled", { item: item.text }) : undefined;
    },
  };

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
      <div data-checklist="" className="flex flex-col gap-1.5">
        {total > 0 && (
          <div
            aria-hidden="true"
            className="mb-1 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <i
              className="block h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${(done / total) * 100}%` }}
            />
          </div>
        )}
        {total === 0 && (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        )}
        <DndContext
          id={contextId}
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{
            container: spokenIn ?? undefined,
            announcements,
            screenReaderInstructions: { draggable: t("drag.instructions") },
          }}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={items.map(({ id }) => id)}
            strategy={verticalListSortingStrategy}
          >
            <ul ref={list} className="flex flex-col empty:hidden">
              {items.map((item, at) => (
                <Row
                  key={item.id}
                  item={item}
                  editing={editing === item.id}
                  onTick={(done) =>
                    write({ kind: "tick", itemId: item.id, done })
                  }
                  onEdit={() => setEditing(item.id)}
                  onRename={(text) => rename(item, text)}
                  onStopEditing={(refocus) => {
                    setEditing(null);
                    if (refocus) {
                      focusNext.current = `[data-item-id="${item.id}"] [data-rename]`;
                    }
                  }}
                  onRemove={() => remove(item, at)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <div className="flex min-h-9 items-center gap-1.5 max-md:min-h-11">
          <Plus
            aria-hidden="true"
            className="mx-1.5 size-4 flex-none text-muted-foreground"
          />
          <input
            ref={addField}
            data-add-item=""
            aria-label={t("addLabel")}
            // Full, it stays as it is, with the focus: Enter says why nothing
            // is added.
            aria-describedby={full ? `${hintId} ${fullId}` : hintId}
            placeholder={t("add")}
            value={draft}
            maxLength={maxItemLength * 2}
            enterKeyHint="enter"
            onChange={(event) =>
              setDraft(event.target.value.replace(/[\r\n]+/g, " "))
            }
            onKeyDown={(event) => enterOnly(event, add)}
            className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:h-11"
          />
        </div>
        <p id={hintId} className="sr-only">
          {t("addHint")}
        </p>
        {full && (
          <p id={fullId} className="text-xs text-muted-foreground">
            {t("full", { max: maxItems })}
          </p>
        )}
        <div ref={setSpokenIn} />
        {problem && (
          <p
            role="alert"
            data-checklist-error={problem}
            className="text-[13px] text-destructive"
          >
            {t(`errors.${problem}`)}
          </p>
        )}
      </div>
    </Section>
  );
}
