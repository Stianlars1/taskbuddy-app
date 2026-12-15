"use client";

import { XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog } from "radix-ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { addressWithTask } from "@/lib/task/url";
import { cn } from "@/lib/utils";

import { opensThroughPanel, type TaskTarget } from "./open-task";

// The board's task panel. Which task it shows is in the address (`?task=12`),
// read on the server, which renders the panel's contents. A click shows the
// panel at once, with a placeholder until the server's contents arrive.

type TaskPanelContext = {
  /** Shows the task in the panel, and adds it to the address. */
  openTask: (taskId: number) => void;
};

const Context = createContext<TaskPanelContext | null>(null);

type UnsavedChanges = {
  /** Says whether the panel's form holds changes that are not saved. */
  setDirty: (dirty: boolean) => void;
  /** Closes the panel without asking: the form's Cancel. */
  discardAndClose: () => void;
  /**
   * Closes the panel without asking, and calls `afterClose` once it is closed,
   * in place of giving the focus back to the card (a task just deleted).
   */
  closeThen: (afterClose: () => void, taskId: number) => void;
};

const UnsavedContext = createContext<UnsavedChanges | null>(null);

/** Why the panel asks whether to drop unsaved changes. */
type Asking =
  | { why: "close" | "back" }
  | { why: "open"; target: TaskTarget; go: () => void };

/**
 * For the panel's form: while `dirty`, closing the panel (the close button,
 * Escape, the scrim, the browser's Back) asks first, and so does opening
 * another task from the search and leaving the page.
 */
export function useUnsavedChanges(dirty: boolean): {
  discardAndClose: () => void;
} {
  const unsaved = useContext(UnsavedContext);
  if (!unsaved) throw new Error("useUnsavedChanges needs a <TaskPanel>.");
  const { setDirty, discardAndClose } = unsaved;
  useEffect(() => {
    setDirty(dirty);
  }, [setDirty, dirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
  return { discardAndClose };
}

/**
 * For what in the panel closes it on its own (Delete): closes the panel of
 * `taskId`, then runs `afterClose` in place of giving the card the focus.
 */
export function useClosePanel(): (
  afterClose: () => void,
  taskId: number,
) => void {
  const unsaved = useContext(UnsavedContext);
  if (!unsaved) throw new Error("useClosePanel needs a <TaskPanel>.");
  return unsaved.closeThen;
}

/** For the board's cards, which open the panel. */
export function useTaskPanel(): TaskPanelContext {
  const context = useContext(Context);
  if (!context) throw new Error("useTaskPanel needs a <TaskPanel>.");
  return context;
}

/**
 * The panel, and around `children` (the board) the way to open it. `task` is
 * the task the address names, as written there, and `contents` what the server
 * made of it.
 */
export function TaskPanel({
  task,
  contents,
  children,
}: {
  task: string | null;
  contents: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("TaskPanel");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startNavigation] = useTransition();
  // The task shown: the one in the address, or the one just clicked while the
  // server makes its contents.
  const [shown, show] = useOptimistic(task);
  // True when the panel was opened here: closing goes back to the address
  // before it, so the browser's Back does not open it again.
  const openedHere = useRef(false);
  useEffect(
    // The page is left. Next keeps it, hidden, with this: a task that is open
    // when it is shown again may have been opened from another page. (Not when
    // Back closes the panel: after Forward the board is still the one before.)
    () => () => {
      openedHere.current = false;
    },
    [],
  );
  // Closed by going back: closed at once, before the address has changed.
  const [closedTask, setClosedTask] = useState<string | null>(null);
  // The card the panel was opened from, to give the focus back to.
  const [cardTask, setCardTask] = useState(task);
  // Asking whether to drop unsaved changes: the panel was about to close, Back
  // was pressed, or the search is to open another task.
  const [asking, setAsking] = useState<Asking | null>(null);
  const [addressTask, setAddressTask] = useState(task);
  if (addressTask !== task) {
    // The address changed (Back, Forward, a link): it says what is open, and
    // a question about the task that was open has no answer to wait for.
    setAddressTask(task);
    setClosedTask(null);
    setAsking(null);
    if (task !== null) setCardTask(task);
  }

  const open = shown !== null && shown !== closedTask;
  // What the panel shows: the server's contents for the task in the address,
  // or a placeholder while they are on their way. While it closes it keeps
  // what it showed last, not a placeholder or nothing.
  const loading = useMemo(() => <TaskPanelLoading label={t("loading")} />, [t]);
  const body = shown === null ? null : shown === task ? contents : loading;
  const [lastBody, setLastBody] = useState<ReactNode>(open ? body : null);
  if (open && body !== lastBody) setLastBody(body);

  // Whether the panel's form holds changes that are not saved.
  const [dirty, setDirty] = useState(false);
  // A save that lands while the question is open leaves nothing to drop.
  if (!dirty && asking !== null) setAsking(null);
  // Once there are changes, an entry with the same address is on top of the
  // history, so Back stays on the task and the panel can ask first. It stays
  // after a save (taking it off would have Next restore the entry below it):
  // Back from it then closes the panel, and closing takes it off first. The
  // entry is tracked here, not in its state: Next writes over that.
  const guarded = useRef(false);
  const dirtyNow = useRef(false);
  useEffect(() => {
    dirtyNow.current = dirty;
  }, [dirty]);
  // Pops of that entry made here, which are not the user's Back.
  const ownPops = useRef(0);

  const pushGuard = useCallback(() => {
    if (guarded.current) return;
    guarded.current = true;
    // Without an address, and with Next's own state copied: Next lets it be.
    window.history.pushState({ ...window.history.state }, "");
  }, []);

  /** Takes the entry off the history again; resolves once it is off. */
  const dropGuard = useCallback((): Promise<void> => {
    if (!guarded.current) return Promise.resolve();
    guarded.current = false;
    ownPops.current += 1;
    return new Promise((resolve) => {
      const done = () => {
        window.removeEventListener("popstate", done);
        resolve();
      };
      window.addEventListener("popstate", done);
      window.history.back();
    });
  }, []);

  useEffect(() => {
    function onPopState() {
      if (ownPops.current > 0) {
        ownPops.current -= 1;
        return;
      }
      // Back left the entry: the address is the task's still. Ask, or close
      // as Back would have without the entry.
      if (guarded.current) {
        guarded.current = false;
        if (dirtyNow.current) setAsking({ why: "back" });
        else void closeRef.current();
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!dirty || !open) return;
    if (asking === null) pushGuard();
    // A reload or leaving the site: the browser asks, in its own words.
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, open, asking, pushGuard]);

  const openTask = useCallback(
    (taskId: number) => {
      openedHere.current = true;
      setClosedTask(null);
      setCardTask(String(taskId));
      startNavigation(() => {
        show(String(taskId));
        router.push(addressWithTask(pathname, searchParams, taskId), {
          scroll: false,
        });
      });
    },
    [pathname, router, searchParams, show],
  );

  /** Closes the panel, or asks first while there are unsaved changes. */
  function requestClose() {
    if (dirty) setAsking({ why: "close" });
    else void close();
  }

  /** Drops the changes, and closes the panel or opens the other task. */
  function discard() {
    setAsking(null);
    setDirty(false);
    if (asking?.why === "open") void openOther(asking.target, asking.go);
    else void close();
  }

  /** A task to open from the search: asks first, as closing does. */
  function requestOpen(target: TaskTarget, go: () => void) {
    // The task that is open stays as it is, with its changes.
    if (open && target.onThisBoard && shown === String(target.taskId)) return;
    if (open && dirty) setAsking({ why: "open", target, go });
    else void openOther(target, go);
  }

  async function openOther(target: TaskTarget, go: () => void) {
    // The entry for unsaved changes goes first: left under the new one, the
    // next Back would be taken for a Back from it.
    await dropGuard();
    // Over an open panel the entry before is another task, which closing must
    // not open again.
    openedHere.current = !open && target.onThisBoard;
    setClosedTask(null);
    startNavigation(() => {
      // The placeholder takes the form's place at once, so nothing more is
      // typed into it. Without a panel another board's is not shown here.
      if (open || target.onThisBoard) show(String(target.taskId));
      go();
    });
  }

  /** Keeps the panel open with its changes. */
  function keepEditing() {
    setAsking(null);
  }

  async function close() {
    // The entry for unsaved changes goes first, so the steps below start
    // from the task's own entry.
    await dropGuard();
    const back = openedHere.current;
    openedHere.current = false;
    // Next adds the history entry when the server has answered, not at the
    // click: until the address has the task, going back would leave the board.
    // The open that is still on its way is replaced instead.
    if (back && task !== null && task === shown) {
      setClosedTask(shown);
      router.back();
      return;
    }
    startNavigation(() => {
      show(null);
      router.replace(addressWithTask(pathname, searchParams, null), {
        scroll: false,
      });
    });
  }

  const context = useMemo(() => ({ openTask }), [openTask]);
  // The latest of these, behind functions that stay the same.
  const discardRef = useRef(discard);
  const closeRef = useRef(close);
  const requestOpenRef = useRef(requestOpen);
  const openRef = useRef(open);
  const shownRef = useRef(shown);
  useEffect(() => {
    // Opened again: nothing from an earlier close is run at the next one,
    // also when it opens before the last close has ended.
    if (open && !openRef.current) afterClose.current = null;
    openRef.current = open;
    shownRef.current = shown;
    discardRef.current = discard;
    closeRef.current = close;
    requestOpenRef.current = requestOpen;
  });
  useEffect(
    () => opensThroughPanel((target, go) => requestOpenRef.current(target, go)),
    [],
  );
  const content = useRef<HTMLDivElement>(null);
  // What to do once the panel has closed, instead of focusing the card.
  const afterClose = useRef<(() => void) | null>(null);
  const unsaved = useMemo(
    () => ({
      setDirty,
      discardAndClose: () => discardRef.current(),
      closeThen: (then: () => void, taskId: number) => {
        if (openRef.current) {
          // Another task's panel, opened meanwhile: left as it is.
          if (shownRef.current !== String(taskId)) return then();
          afterClose.current = then;
          return discardRef.current();
        }
        // Still closing (Escape while the delete was on its way): its close
        // gives the focus. Closed: at once, and nothing is kept for later.
        if (content.current) afterClose.current = then;
        else then();
      },
    }),
    [],
  );

  return (
    <Context value={context}>
      {children}
      <Dialog.Root open={open} onOpenChange={(next) => !next && requestClose()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
          <Dialog.Content
            ref={content}
            aria-describedby={undefined}
            // The panel itself takes the focus, so it is read from its title;
            // Tab goes on to the close button.
            tabIndex={-1}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              // Nothing from an earlier close is run at the next one.
              afterClose.current = null;
              (event.currentTarget as HTMLElement | null)?.focus();
            }}
            onEscapeKeyDown={(event) => {
              // A field that takes Escape itself (an item being renamed or
              // moved) keeps it: the panel stays open.
              const target = event.target;
              if (
                target instanceof Element &&
                target.closest("[data-own-escape]")
              ) {
                event.preventDefault();
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const then = afterClose.current;
              afterClose.current = null;
              if (then) return then();
              // Back to the card the task was opened from, when it is there.
              const card = document.querySelector(
                `[data-card-id="${CSS.escape(cardTask ?? "")}"]`,
              );
              if (card instanceof HTMLElement) card.focus();
            }}
            className={cn(
              "fixed z-50 flex flex-col bg-surface text-foreground shadow-lift outline-none",
              "duration-300 ease-(--ease-drawer) motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
              // A sheet at the right from md up, a drawer from below under it.
              "md:inset-y-0 md:right-0 md:w-[600px] md:max-w-full md:border-l md:border-border md:data-open:slide-in-from-right-10 md:data-closed:slide-out-to-right-10",
              "max-md:inset-x-0 max-md:top-10 max-md:bottom-0 max-md:rounded-t-[20px] max-md:data-open:slide-in-from-bottom-15 max-md:data-closed:slide-out-to-bottom-15",
            )}
          >
            <span
              aria-hidden="true"
              className="mx-auto mt-2 block h-[5px] w-10 flex-none rounded-[3px] bg-border-strong md:hidden"
            />
            <UnsavedContext value={unsaved}>
              {open ? body : lastBody}
            </UnsavedContext>
            <DiscardPrompt
              open={asking !== null}
              onKeep={keepEditing}
              onDiscard={discard}
              onClosed={() => content.current?.focus()}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Context>
  );
}

/** Asks whether to drop the changes that are not saved. */
function DiscardPrompt({
  open,
  onKeep,
  onDiscard,
  onClosed,
}: {
  open: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onClosed: () => void;
}) {
  const t = useTranslations("TaskPanel.edit.discard");
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onKeep()}>
      <AlertDialogContent
        size="sm"
        // No button opened it, so there is none to give the focus back to.
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDiscard}>
            {t("discard")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The panel's close button, as its head shows it. */
export function TaskPanelClose() {
  const t = useTranslations("TaskPanel");
  return (
    <Dialog.Close asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-9 flex-none text-muted-foreground hover:text-foreground max-md:size-11"
      >
        <XIcon aria-hidden="true" />
        <span className="sr-only">{t("close")}</span>
      </Button>
    </Dialog.Close>
  );
}

/** The panel's head: where the task is, and the close button. */
export function TaskPanelHead({ children }: { children?: ReactNode }) {
  return (
    <div className="flex h-14 flex-none items-center gap-1.5 border-b border-border pr-2.5 pl-5 max-md:h-auto max-md:border-b-0 max-md:py-1.5 max-md:pr-2 max-md:pl-4">
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
      <TaskPanelClose />
    </div>
  );
}

/** The panel's title, which names the dialog. */
export function TaskPanelTitle({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Shown in place of the placeholder while the panel has the focus: the
    // panel's name has changed, which a screen reader does not read out. The
    // title takes the focus, so it is read.
    const element = title.current;
    const panel = element?.closest('[role="dialog"]');
    if (element && panel && document.activeElement === panel) element.focus();
  }, []);
  return (
    <Dialog.Title
      ref={title}
      tabIndex={-1}
      className={cn(
        "outline-none",
        "text-2xl/8 font-semibold tracking-[-0.015em] wrap-anywhere text-foreground max-md:text-[22px]/[30px]",
        className,
      )}
    >
      {children}
    </Dialog.Title>
  );
}

/** While the server makes the panel's contents. */
export function TaskPanelLoading({ label }: { label: string }) {
  return (
    <>
      <TaskPanelHead>
        <Skeleton className="h-4 w-48 max-md:hidden" />
      </TaskPanelHead>
      <div
        role="status"
        className="flex flex-col gap-6 px-7 pt-[22px] pb-7 max-md:px-5 max-md:pt-1"
      >
        <Dialog.Title className="sr-only">{label}</Dialog.Title>
        <Skeleton className="h-8 w-3/4" />
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-7 w-full" />
          ))}
        </div>
        <Skeleton className="h-24 w-full" />
      </div>
    </>
  );
}
