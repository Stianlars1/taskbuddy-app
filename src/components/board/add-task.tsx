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

// As the API takes a title.
const maxTitleLength = 255;

type Message = Exclude<CreateTaskResult["status"], "created">;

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
  // What a screen reader says after a task was added.
  const [added, setAdded] = useState("");
  const [pending, startCreate] = useTransition();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // Set when the field is closed from the keyboard or its button, not by a
  // click elsewhere: the focus goes back to "Add task".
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
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = title.trim();
    if (pending) return;
    if (!text) return inputRef.current?.focus();
    setMessage(null);
    setAdded("");
    startCreate(async () => {
      let status: CreateTaskResult["status"];
      try {
        ({ status } = await createTaskAction(
          { boardId, statusId, title: text },
          locale,
        ));
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action, is a failed task.
        unstable_rethrow(error);
        console.error("Creating a task failed.", error);
        status = "failed";
      }
      if (status === "created") {
        setTitle("");
        setAdded(t("created", { title: text, lane: laneName }));
      } else {
        // The title stays, so that trying again is one key.
        setMessage(status);
      }
      inputRef.current?.focus();
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    // Not while the task is on its way: the answer still has to be shown.
    if (!pending) close();
  }

  // A title is one line: Enter adds the task (also with Shift), and is not a
  // line break. Not while a word is being composed (an IME's Enter).
  function onFieldKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className="px-2 pb-2">
      {/* Always in the page, so that what it says is read out. */}
      <p role="status" className="sr-only">
        {added}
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
              setTitle(event.target.value.replace(/\r\n?|\n/g, " "));
              if (message) setMessage(null);
            }}
            onKeyDown={onFieldKeyDown}
            readOnly={pending}
            rows={1}
            maxLength={maxTitleLength}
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
              role={message === "changed" ? "status" : "alert"}
              className={cn(
                "flex items-start gap-1.5 px-1.5 text-xs/[18px]",
                message === "changed"
                  ? "text-muted-foreground"
                  : "text-destructive",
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
            setAdded("");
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
