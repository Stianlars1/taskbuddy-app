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

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { addressWithTask } from "@/lib/task/url";
import { cn } from "@/lib/utils";

// The board's task panel. Which task it shows is in the address (`?task=12`),
// read on the server, which renders the panel's contents. A click shows the
// panel at once, with a placeholder until the server's contents arrive.

type TaskPanelContext = {
  /** Shows the task in the panel, and adds it to the address. */
  openTask: (taskId: number) => void;
};

const Context = createContext<TaskPanelContext | null>(null);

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
  // Closed by going back: closed at once, before the address has changed.
  const [closedTask, setClosedTask] = useState<string | null>(null);
  // The card the panel was opened from, to give the focus back to.
  const [cardTask, setCardTask] = useState(task);
  const [addressTask, setAddressTask] = useState(task);
  if (addressTask !== task) {
    // The address changed (Back, Forward, a link): it says what is open.
    setAddressTask(task);
    setClosedTask(null);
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

  function close() {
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

  return (
    <Context value={context}>
      {children}
      <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
          <Dialog.Content
            aria-describedby={undefined}
            // The panel itself takes the focus, so it is read from its title;
            // Tab goes on to the close button.
            tabIndex={-1}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement | null)?.focus();
            }}
            onCloseAutoFocus={(event) => {
              // Back to the card the task was opened from, when it is there.
              event.preventDefault();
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
            {open ? body : lastBody}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Context>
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
