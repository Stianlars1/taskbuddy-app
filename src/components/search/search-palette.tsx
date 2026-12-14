"use client";

import { Moon, SearchIcon, Sun, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Dialog } from "radix-ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { openTaskFrom } from "@/components/task/open-task";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Kbd,
} from "@/components/ui/command";
import { Spinner } from "@/components/ui/spinner";
import { usePathname, useRouter } from "@/i18n/navigation";
import { isTextEntry } from "@/lib/keyboard";
import {
  type SearchController,
  type SearchLine,
  type SearchState,
  searchController,
} from "@/lib/search/controller";
import { boardInPath, maxQueryLength, queryOf } from "@/lib/search/query";
import type { Hit } from "@/lib/search/schema";
import { cn } from "@/lib/utils";

import { askSearch } from "./ask";
import { hitValue, SearchHit } from "./search-hit";

// The search palette (Cmd/Ctrl+K): the user's tasks on every board, found by
// the API. The browser asks the app's own route, which asks the API with the
// session's token; the token never reaches the browser.

const themeValue = "action-theme";
/** The keys that move the selection. */
const moves = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

/**
 * On a button inside the palette: cmdk takes every Enter for the selected row,
 * and the button would get no click.
 */
function keepEnter(event: ReactKeyboardEvent) {
  if (event.key === "Enter") event.stopPropagation();
}

/** Cmd+K or Ctrl+K, without Shift or Alt (which mean other things). */
function isPaletteKey(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "k"
  );
}

/**
 * The dialog of this role that is open now, if any. Only one that is seen: Next
 * keeps the page that was left in the document, hidden, with its panel.
 */
const openDialog = (role: "dialog" | "alertdialog") =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      `[role="${role}"][data-state="open"]`,
    ),
  ).find((dialog) => dialog.checkVisibility());

const noSubscription = () => () => {};
const isApple = () =>
  /Mac|iPhone|iPad|iPod/.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform || navigator.userAgent,
  );

/**
 * ⌘ K on Apple's systems, Ctrl K elsewhere. Known in the browser only: the
 * server renders neither, and nothing differs at hydration. It shows up right
 * after, the one change in the frame that does (README, the shell): nothing is
 * rendered under it, so no part of the page that is on its way is thrown away.
 */
function ShortcutHint() {
  const apple = useSyncExternalStore(noSubscription, isApple, () => null);
  if (apple === null) return null;
  return (
    <span aria-hidden="true" className="ml-auto hidden gap-1 md:inline-flex">
      <Kbd>{apple ? "⌘" : "Ctrl"}</Kbd>
      <Kbd>K</Kbd>
    </span>
  );
}

/**
 * The shell's search button and the palette it opens. Cmd/Ctrl+K opens it
 * from anywhere but a text field (where the key is the field's own), and
 * closes it from its own field.
 */
export function SearchPalette() {
  const t = useTranslations("SearchPalette");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // What had the focus before: the button, or where the key was pressed.
  const before = useRef<Element | null>(null);
  // The search on its way: it outlives the palette it was typed in.
  const line = useRef<SearchLine["current"]>(null);
  // Closed to open a task: the focus is the panel's.
  const leaving = useRef(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isPaletteKey(event)) return;
      // A question waits for its answer.
      if (openDialog("alertdialog")) return;
      const own =
        inputRef.current !== null && event.target === inputRef.current;
      if (!own && isTextEntry(event.target)) return;
      event.preventDefault();
      // Held down, it is still one press.
      if (!event.repeat) setOpen((now) => !now);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button
          ref={buttonRef}
          type="button"
          variant="outline"
          aria-keyshortcuts="Meta+K Control+K"
          className="h-9 gap-2 bg-surface px-2.5 font-normal text-muted-foreground hover:bg-surface-2 md:w-[340px] md:justify-start"
        >
          <SearchIcon aria-hidden="true" />
          <span className="max-md:sr-only">{t("button")}</span>
          <ShortcutHint />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            before.current = document.activeElement;
            inputRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (leaving.current) {
              leaving.current = false;
              // A panel that was open already does not take it by itself; a
              // question it asks, or a panel just opened, has it by now.
              if (document.activeElement === document.body)
                openDialog("dialog")?.focus();
              return;
            }
            const back = before.current;
            const there =
              back instanceof HTMLElement &&
              back.isConnected &&
              back !== document.body;
            (there ? back : buttonRef.current)?.focus();
          }}
          className={cn(
            "fixed top-[12dvh] left-1/2 z-50 flex w-[640px] max-w-[calc(100%-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lift outline-none",
            "duration-200 ease-(--ease-drawer) motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-98",
            "max-md:top-2 max-md:max-w-[calc(100%-16px)]",
          )}
        >
          <Dialog.Title className="sr-only">{t("title")}</Dialog.Title>
          <PaletteBody
            inputRef={inputRef}
            line={line}
            onClose={() => setOpen(false)}
            onLeave={() => {
              leaving.current = true;
              setOpen(false);
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The hits the palette shows in a state: while it asks, the ones before. */
const hitsOf = (state: SearchState): Hit[] | null =>
  state.kind === "found" || state.kind === "loading" ? state.hits : null;

/** The first row that can be opened: what Enter opens. */
function firstValue(hits: Hit[] | null, actions: string[]): string {
  const hit = hits?.find(({ boards }) => boards.length > 0);
  return hit ? hitValue(hit) : (actions[0] ?? "");
}

/** Made when the palette opens, and gone when it closes. */
function PaletteBody({
  inputRef,
  line,
  onClose,
  onLeave,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  line: SearchLine;
  onClose: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations("SearchPalette");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [text, setText] = useState("");
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const controller = useRef<SearchController | null>(null);

  useEffect(() => {
    const made = searchController({
      ask: (query) => askSearch(locale, query),
      show: setState,
      line,
    });
    controller.current = made;
    return () => made.stop();
  }, [locale, line]);

  const hits = hitsOf(state);
  const query = "query" in state ? state.query : "";
  const loading = state.kind === "loading";
  const currentBoard = boardInPath(pathname);

  const dark = resolvedTheme === "dark";
  const themeLabel = dark ? t("themeLight") : t("themeDark");
  const typed = queryOf(text);
  const showTheme =
    text.trim() === "" ||
    (typed !== null && themeLabel.toLowerCase().includes(typed.toLowerCase()));
  const actions = showTheme ? [themeValue] : [];

  // The first row is selected whenever new hits come.
  const [selected, setSelected] = useState(() => firstValue(hits, actions));
  const [selectedFor, setSelectedFor] = useState(hits);
  if (selectedFor !== hits) {
    setSelectedFor(hits);
    setSelected(firstValue(hits, actions));
  }
  // While it asks, the rows on show are for the query before, and cmdk has
  // selected the first of them by itself. Enter takes one only when the user
  // moved to it after typing.
  const [moved, setMoved] = useState(false);
  const waiting = loading && !moved;
  const values = [
    ...(hits ?? []).filter(({ boards }) => boards.length > 0).map(hitValue),
    ...actions,
  ];
  const value = values.includes(selected) ? selected : (values[0] ?? "");

  // cmdk says which row is selected (aria-activedescendant) only when it moved
  // the selection itself, not when `value` did: without this a screen reader
  // hears nothing, or the row before. After every render, since cmdk writes it.
  useEffect(() => {
    const field = inputRef.current;
    const row = waiting
      ? null
      : field
          ?.closest("[cmdk-root]")
          ?.querySelector(`[cmdk-item][data-value="${CSS.escape(value)}"]`);
    if (row) field?.setAttribute("aria-activedescendant", row.id);
    else field?.removeAttribute("aria-activedescendant");
  });

  function type(next: string) {
    setText(next);
    setMoved(false);
    controller.current?.type(next);
  }

  function openTask(taskId: number, boardId: number) {
    onLeave();
    const onThisBoard = boardId === currentBoard;
    openTaskFrom({ taskId, onThisBoard }, () =>
      router.push(`/boards/${boardId}?task=${taskId}`, {
        scroll: !onThisBoard,
      }),
    );
  }

  return (
    <Command
      shouldFilter={false}
      loop
      // cmdk names its field with this (a hidden <label>).
      label={t("inputLabel")}
      value={value}
      onValueChange={setSelected}
      onKeyDown={(event) => {
        // While a word is being composed (an IME) the keys are its own.
        if (moves.has(event.key) && !event.nativeEvent.isComposing) {
          setMoved(true);
        }
        // Not handled by cmdk then.
        if (event.key === "Enter" && waiting) event.preventDefault();
      }}
    >
      <CommandInput
        ref={inputRef}
        value={text}
        onValueChange={type}
        placeholder={t("placeholder")}
        maxLength={maxQueryLength}
      >
        {loading && (
          <Spinner aria-hidden="true" className="text-muted-foreground" />
        )}
        <Dialog.Close asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onKeyDown={keepEnter}
            className="size-7 flex-none text-muted-foreground hover:text-foreground max-md:size-10"
          >
            <XIcon aria-hidden="true" />
            <span className="sr-only">{t("close")}</span>
          </Button>
        </Dialog.Close>
      </CommandInput>

      <Status
        state={state}
        onRetry={() => {
          // The button goes away with the message.
          inputRef.current?.focus();
          type(text);
        }}
      />

      <CommandList
        label={t("results")}
        className={cn(values.length === 0 && !hits?.length && "hidden")}
      >
        {hits && hits.length > 0 && (
          <CommandGroup
            heading={t("tasks")}
            className={cn(loading && "opacity-60 transition-opacity")}
          >
            {hits.map((hit) => (
              <SearchHit
                key={hit.id}
                hit={hit}
                query={query}
                currentBoard={currentBoard}
                onOpen={openTask}
              />
            ))}
          </CommandGroup>
        )}
        {showTheme && (
          <CommandGroup heading={t("actions")}>
            <CommandItem
              value={themeValue}
              onSelect={() => {
                setTheme(dark ? "light" : "dark");
                onClose();
              }}
            >
              {dark ? (
                <Sun
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
              ) : (
                <Moon
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
              )}
              {themeLabel}
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>

      <div
        aria-hidden="true"
        className="flex h-11 flex-none items-center gap-4 border-t border-border bg-surface-2 px-4 text-xs text-muted-foreground max-md:hidden"
      >
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("footer.select")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          {t("footer.open")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>esc</Kbd>
          {t("footer.close")}
        </span>
        <span className="ml-auto">{t("footer.scope")}</span>
      </div>
    </Command>
  );
}

/**
 * What the palette says about the search, read out when it changes: a hint
 * before anything is typed, the count of hits, no hits, or what went wrong.
 */
function Status({
  state,
  onRetry,
}: {
  state: SearchState;
  onRetry: () => void;
}) {
  const t = useTranslations("SearchPalette");
  let message: string | null = null;
  let spoken: string | null = null;
  let action: { label: string; run: () => void } | null = null;
  switch (state.kind) {
    case "idle":
      message = t("hint");
      break;
    case "loading":
      if (state.hits === null) message = t("searching");
      break;
    case "found":
      spoken = t("found", { count: state.hits.length });
      break;
    case "none":
      message = t("none", { query: state.query });
      break;
    case "busy":
      message = t("busy");
      action = { label: t("retry"), run: onRetry };
      break;
    case "unavailable":
      message = t("unavailable");
      action = { label: t("retry"), run: onRetry };
      break;
    case "failed":
      message = t("failed");
      action = { label: t("retry"), run: onRetry };
      break;
    case "signedOut":
      message = t("signedOut");
      // The page asked again goes through the proxy, which sends it to sign-in.
      action = { label: t("signIn"), run: () => window.location.reload() };
      break;
  }
  const problem =
    state.kind === "busy" ||
    state.kind === "unavailable" ||
    state.kind === "failed" ||
    state.kind === "signedOut";

  return (
    <div
      className={cn(
        "flex flex-none items-center gap-3 px-4 text-sm",
        (message || action) && "py-3",
        problem ? "text-foreground" : "text-muted-foreground",
      )}
      data-state={state.kind}
      data-testid="search-status"
    >
      <p role="status" aria-live="polite" className="min-w-0 flex-1">
        {message}
        {spoken && <span className="sr-only">{spoken}</span>}
      </p>
      {action && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-none"
          onKeyDown={keepEnter}
          onClick={action.run}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
