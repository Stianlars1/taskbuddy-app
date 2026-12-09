"use client";

import { CircleAlert, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { cn } from "cn";
import {
  type SubmitEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { Button } from "@/components/ui/button";
import {
  createTaskAction,
  type CreateTaskResult,
} from "@/server/boards/actions";

type Message = Exclude<CreateTaskResult["status"], "created">;

/**
 * True while an input method composes a word: its Enter and Escape are for the
 * word. Safari sends the key that ends the word with isComposing false and
 * keyCode 229.
 */
const isComposing = (event: KeyboardEvent) =>
  event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;

// Said at once, as errors. "changed" and "unknown" ask the user to look, and go
// to the status instead.
const alerts: ReadonlySet<Message> = new Set(["failed", "invalid"]);

/**
 * "Add task" at the foot of a lane: a field for the title, opened by the
 * button. Enter adds the task at the bottom of the lane and leaves the field
 * open, empty, for the next one; Escape closes it and gives the focus back to
 * the button. The new card comes with the board the page reads again.
 */
export function AddTask({
  boardId,
  statusId,
  laneName,
}: {
  boardId: string;
  statusId: number;
  laneName: string;
}) {
  const t = useTranslations("Board.create");
  const locale = useLocale();
  const hintId = useId();
  const messageId = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  // What a screen reader is told without moving the focus: that a task was
  // added, or that it was not and why. An error (`alert`) is said by itself.
  const [said, say] = useState("");
  // The titles whose task may have been made after all (`unknown`): none is
  // sent again while the field is open, so that one more Enter cannot make a
  // task twice. Closing the field (or reading the page again) forgets them.
  const [unsure, setUnsure] = useState<ReadonlySet<string>>(() => new Set());
  const [pending, startCreate] = useTransition();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // Set when the field is closed (Escape or "Cancel"): the focus goes back to
  // "Add task", and not when the lane is drawn for the first time.
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      openRef.current?.focus();
    }
  }, [open]);

  function close() {
    returnFocus.current = true;
    setOpen(false);
    setTitle("");
    setMessage(null);
    setUnsure(new Set());
    say("");
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = title.trim();
    if (pending) return;
    if (!text) return inputRef.current?.focus();
    if (unsure.has(text)) {
      setMessage("unknown");
      say(t("unknown"));
      return inputRef.current?.focus();
    }
    setMessage(null);
    say("");
    startCreate(async () => {
      let status: CreateTaskResult["status"];
      try {
        ({ status } = await createTaskAction(
          { boardId, statusId, title: text },
          locale,
        ));
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action: the task may or may
        // not have been made.
        unstable_rethrow(error);
        console.error("Creating a task failed.", error);
        status = "unknown";
      }
      if (status === "unknown")
        setUnsure((titles) => new Set(titles).add(text));
      if (status === "created") {
        setTitle("");
        say(t("created", { title: text, lane: laneName }));
      } else {
        // The title stays: after `changed` or `failed`, trying again is one
        // key; after `unknown`, the title has to be changed first.
        setMessage(status);
        if (!alerts.has(status)) say(t(status));
      }
      inputRef.current?.focus();
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // An IME's Escape ends the word being composed, not the form.
    if (event.key !== "Escape" || isComposing(event)) return;
    event.preventDefault();
    // Not while the task is on its way: the answer still has to be shown.
    if (!pending) close();
  }

  // A title is one line: Enter adds the task (also with Shift), and is not a
  // line break. Not while a word is being composed (an IME's Enter).
  function onFieldKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || isComposing(event)) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className="px-2 pb-2">
      {/* Always in the page, so that what it says is read out. */}
      <p role="status" className="sr-only">
        {said}
      </p>
      {open ? (
        <form
          onSubmit={submit}
          onKeyDown={onKeyDown}
          aria-busy={pending}
          className="flex flex-col gap-2 rounded-[10px] border border-card-border bg-card p-2 shadow-card has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-ring/50"
        >
          {/* A text area, so that a long title wraps as it does on the card. */}
          <textarea
            ref={inputRef}
            value={title}
            onChange={(event) => {
              // A pasted line break is a space: the title is one line.
              const next = event.target.value.replace(/\r\n?|\n/g, " ");
              setTitle(next);
              // A message about a title that is no longer there goes. The
              // one about an unsure title stays while it is that title.
              if (message && !unsure.has(next.trim())) {
                setMessage(null);
                say("");
              }
            }}
            onKeyDown={onFieldKeyDown}
            readOnly={pending}
            rows={1}
            autoComplete="off"
            enterKeyHint="done"
            aria-label={t("label", { lane: laneName })}
            aria-describedby={message ? `${messageId} ${hintId}` : hintId}
            aria-invalid={message === "invalid" || undefined}
            placeholder={t("placeholder")}
            className="field-sizing-content min-h-9 w-full resize-none rounded-md bg-transparent px-1.5 py-2 text-sm/5 font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
          />
          <span id={hintId} className="sr-only">
            {t("hint")}
          </span>
          {message && (
            <p
              id={messageId}
              // The others are said by the status above.
              role={alerts.has(message) ? "alert" : undefined}
              className={cn(
                "flex items-start gap-1.5 px-1.5 text-xs/[18px]",
                alerts.has(message)
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-px size-3.5 flex-none"
              />
              {t(message)}
            </p>
          )}
          <div className="flex items-center gap-1.5">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? t("submitting") : t("submit")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={close}
            >
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <button
          ref={openRef}
          type="button"
          aria-label={t("openIn", { lane: laneName })}
          onClick={() => {
            say("");
            setOpen(true);
          }}
          className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium text-muted-foreground transition-colors outline-none hover:bg-hover hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Plus aria-hidden="true" className="size-4" />
          {t("open")}
        </button>
      )}
    </div>
  );
}
