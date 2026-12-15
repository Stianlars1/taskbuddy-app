"use client";

import { Trash2, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  deleteTaskAction,
  type DeleteTaskResult,
  restoreTaskAction,
  type RestoreTaskResult,
  type TaskPlace,
} from "@/server/tasks/trash-actions";

import { useClosePanel } from "./task-panel";

// Delete in the task panel moves the task to the bin (DELETED), and a message
// at the bottom of the board offers Undo, which moves it back to its status
// and place. The board has no lane for the bin, so Undo is the way back here:
// the message stays while the pointer or the focus is on it.

/** A task just moved to the bin, and where it was. */
type Deleted = {
  taskId: number;
  title: string;
  boardId: string;
  from: TaskPlace;
  /** The name of the lane it was in, as the board says it. */
  lane: string | null;
};

type Toast = Deleted & {
  state:
    | "deleted"
    | "undoing"
    | "restored"
    | Exclude<RestoreTaskResult["status"], "restored">;
};

type Trash = { deleted: (task: Deleted) => void };

const TrashContext = createContext<Trash | null>(null);

/** How long the message stays, unless the pointer or the focus is on it. */
const showFor = { deleted: 10_000, other: 6_000 } as const;

/** The board's card for `taskId`, once the board shows it. */
const cardOf = (taskId: number) =>
  document.querySelector<HTMLElement>(`[data-card-id="${taskId}"]`);

/**
 * Where the focus goes when the message closes from the keyboard: the card
 * that now has the deleted one's place in its lane, or the lane's last card.
 */
function placeOf({ from }: Deleted): HTMLElement | null {
  const lane = document.getElementById(`lane-${from.statusId}`);
  const cards = lane
    ?.closest("section")
    ?.querySelectorAll<HTMLElement>("[data-card-id]");
  if (!cards || cards.length === 0) return null;
  return cards[Math.min(from.index, cards.length - 1)];
}

/**
 * Around the board and its panel: the message after a delete, with Undo. One
 * at a time: a second delete takes the first one's place.
 */
export function TaskTrash({
  locale,
  children,
}: {
  locale: string;
  children: ReactNode;
}) {
  const t = useTranslations("TaskPanel.delete");
  const [toast, setToast] = useState<Toast | null>(null);
  const [undoing, startUndo] = useTransition();
  const [held, setHeld] = useState({ pointer: false, focus: false });
  const box = useRef<HTMLDivElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const dismissButton = useRef<HTMLButtonElement>(null);
  // Set when the message is shown: the Undo button takes the focus.
  const focusUndo = useRef(false);
  // Set when Undo answers without a way to try again: the Undo button it had
  // the focus on is gone, so the focus stays in the message on its close.
  const focusDismiss = useRef(false);
  // Set after Undo: the card takes the focus once the board shows it.
  const focusCard = useRef<number | null>(null);

  const deleted = useCallback((task: Deleted) => {
    // Nothing of an earlier message's Undo is done to this one.
    focusCard.current = null;
    focusDismiss.current = false;
    // Not out of a panel opened meanwhile, which keeps the focus in itself.
    focusUndo.current =
      document.querySelector('[role="dialog"], [role="alertdialog"]') === null;
    setToast({ ...task, state: "deleted" });
  }, []);
  const trash = useMemo(() => ({ deleted }), [deleted]);

  useEffect(() => {
    if (focusUndo.current && toast?.state === "deleted") {
      focusUndo.current = false;
      undoButton.current?.focus();
    }
    if (focusDismiss.current && toast?.state !== "undoing") {
      focusDismiss.current = false;
      dismissButton.current?.focus();
    }
  }, [toast]);

  // The card back on the board, after Undo: it takes the focus.
  useEffect(() => {
    const taskId = focusCard.current;
    if (taskId === null || undoing || toast?.state !== "restored") return;
    let frame = 0;
    let tries = 0;
    const look = () => {
      const card = cardOf(taskId);
      if (card) {
        focusCard.current = null;
        card.focus();
      } else if ((tries += 1) < 120) {
        frame = requestAnimationFrame(look);
      }
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [toast, undoing]);

  const toastNow = useRef(toast);
  useEffect(() => {
    toastNow.current = toast;
  });

  /** Closes the message. With the focus in it, the focus goes to the board. */
  const close = useCallback(() => {
    const current = toastNow.current;
    if (current && box.current?.contains(document.activeElement)) {
      placeOf(current)?.focus();
    }
    setToast(null);
    setHeld({ pointer: false, focus: false });
  }, []);

  // The message goes after a while, but not while it is in use.
  const waiting = toast !== null && !undoing && !held.pointer && !held.focus;
  useEffect(() => {
    if (!waiting || !toast) return;
    const timer = setTimeout(
      close,
      toast.state === "deleted" ? showFor.deleted : showFor.other,
    );
    return () => clearTimeout(timer);
  }, [waiting, toast, close]);

  function undo() {
    if (!toast || undoing) return;
    const { taskId, boardId, from } = toast;
    // Only the message of this task takes the answer: a delete meanwhile has
    // put another one in its place.
    const settle = (state: Toast["state"]) =>
      setToast((current) =>
        current?.taskId === taskId ? { ...current, state } : current,
      );
    startUndo(async () => {
      settle("undoing");
      let status: RestoreTaskResult["status"];
      try {
        ({ status } = await restoreTaskAction(
          { taskId, boardId, ...from },
          locale,
        ));
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network:
        // not moved back, as far as the page knows; trying again is safe.
        unstable_rethrow(error);
        console.error("Moving a task out of the bin failed.", error);
        status = "failed";
      }
      // A delete meanwhile has put another message in this one's place: the
      // answer is not this message's, nor is the focus.
      if (toastNow.current?.taskId !== taskId) return;
      if (status === "restored") {
        focusCard.current = taskId;
        // The focus goes to the card, out of the message, which then goes
        // after a while; not every browser says that the Undo button lost it.
        setHeld((h) => ({ ...h, focus: false }));
      }
      if (status === "moved" || status === "notFound") {
        focusDismiss.current = true;
      }
      settle(status);
    });
  }

  const canUndo =
    toast !== null &&
    ["deleted", "undoing", "changed", "failed"].includes(toast.state);
  const text =
    toast === null
      ? null
      : toast.state === "deleted" || toast.state === "undoing"
        ? t("deleted", { title: toast.title })
        : toast.state === "restored"
          ? toast.lane
            ? t("restored", { title: toast.title, lane: toast.lane })
            : t("restoredHere", { title: toast.title })
          : t(
              `errors.undo${
                (
                  {
                    changed: "Changed",
                    failed: "Failed",
                    moved: "Moved",
                    notFound: "NotFound",
                  } as const
                )[toast.state]
              }`,
            );
  const isError =
    toast !== null && !["deleted", "undoing", "restored"].includes(toast.state);

  return (
    <TrashContext value={trash}>
      {children}
      {/* There before anything is said in it, so that it is read out. */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 max-md:bottom-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {toast && (
          <div
            ref={box}
            data-trash-toast={toast.state}
            onPointerEnter={() => setHeld((h) => ({ ...h, pointer: true }))}
            onPointerLeave={() => setHeld((h) => ({ ...h, pointer: false }))}
            onFocus={() => setHeld((h) => ({ ...h, focus: true }))}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setHeld((h) => ({ ...h, focus: false }));
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
            }}
            className={cn(
              "pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-2 rounded-xl border border-border-strong bg-card py-2 pr-2 pl-4 text-sm text-foreground shadow-lift motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2",
              isError && "border-destructive/45",
            )}
          >
            <p
              className={cn(
                "min-w-0 flex-1 wrap-anywhere",
                isError && "text-destructive",
              )}
            >
              {text}
            </p>
            {canUndo && (
              <Button
                ref={undoButton}
                type="button"
                variant="outline"
                size="sm"
                // Not disabled while it works: the focus stays on it, for a
                // second try when the first one does not go through.
                aria-disabled={undoing || undefined}
                onClick={undo}
                className="flex-none aria-disabled:pointer-events-none aria-disabled:opacity-50 max-md:h-11"
              >
                {undoing && <Spinner aria-hidden="true" />}
                {undoing ? t("undoing") : t("undo")}
              </Button>
            )}
            <Button
              ref={dismissButton}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("dismiss")}
              title={t("dismiss")}
              onClick={close}
              className="size-8 flex-none text-muted-foreground max-md:size-11"
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </TrashContext>
  );
}

type DeleteProblem = Exclude<DeleteTaskResult["status"], "deleted">;

/**
 * The panel's Delete: moves the task to the bin, closes the panel (unsaved
 * edits go with it; Undo brings the task back as it was saved) and offers
 * Undo. Nothing is asked first: Undo is the way back.
 */
export function DeleteTaskButton({
  task,
  boardId,
  lane,
  locale,
  onProblem,
}: {
  task: { id: number; title: string };
  boardId: string;
  lane: string | null;
  locale: string;
  onProblem: (problem: DeleteProblem) => void;
}) {
  const t = useTranslations("TaskPanel.delete");
  const trash = useContext(TrashContext);
  if (!trash) throw new Error("DeleteTaskButton needs a <TaskTrash>.");
  const { deleted: showDeleted } = trash;
  const closeThen = useClosePanel();
  const [deleting, startDelete] = useTransition();

  function remove() {
    if (deleting) return;
    startDelete(async () => {
      let result: DeleteTaskResult;
      try {
        result = await deleteTaskAction({ taskId: task.id, boardId }, locale);
      } catch (error) {
        unstable_rethrow(error);
        console.error("Moving a task to the bin failed.", error);
        result = { status: "failed" };
      }
      if (result.status !== "deleted") return onProblem(result.status);
      const deleted: Deleted = {
        taskId: task.id,
        title: task.title,
        boardId,
        from: result.from,
        lane,
      };
      // The message is shown once the panel is gone: while it is open, the
      // rest of the page is hidden from screen readers.
      let shown = false;
      const show = () => {
        if (shown) return;
        shown = true;
        showDeleted(deleted);
      };
      closeThen(show, task.id);
      // Should the panel not say it closed, the message comes all the same.
      setTimeout(show, 1_500);
    });
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-delete-task=""
      aria-label={deleting ? t("deleting") : t("button")}
      title={t("button")}
      disabled={deleting}
      onClick={remove}
      className="ml-auto size-9 flex-none text-muted-foreground hover:bg-destructive-tint hover:text-destructive max-md:size-11"
    >
      {deleting ? (
        <Spinner aria-hidden="true" />
      ) : (
        <Trash2 aria-hidden="true" />
      )}
    </Button>
  );
}
