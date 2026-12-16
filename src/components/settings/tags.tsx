"use client";

import { Check, ChevronDown, Pencil, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  AlertDialog as AlertDialogPrimitive,
  Dialog as DialogPrimitive,
} from "radix-ui";
import {
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { tagColour, tagDot } from "@/components/board/board-card";
import { Spinner } from "@/components/ui/spinner";
import { type TagTone, tagTones } from "@/lib/board/columns";
import {
  maxTagNameLength,
  type ShownTag,
  type TagNameProblem,
  tagChangeOf,
  tagNameProblemFor,
} from "@/lib/tags/change";
import { cn } from "@/lib/utils";
import {
  changeTagAction,
  type ChangeTagResult,
  deleteTagAction,
  type DeleteTagResult,
} from "@/server/tags/actions";
import type { TagRefusal } from "@/server/tags/refusal";

import { SettingsCard } from "./section";

/** One of the user's tags, as the page read it, in the colour it is shown. */
export type TagRow = ShownTag & { taskCount: number };

/** How many rows are shown before "Show all". */
const firstRows = 4;

/**
 * Where the focus goes once the list is read again after a change: the tag
 * was deleted (here, or elsewhere and found out on an edit), or saved.
 */
type FocusAfter =
  | { after: "removed"; tagId: number; index: number }
  | { after: "saved"; tagId: number; name: string };

const buttonBase =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md border px-3.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface aria-disabled:cursor-wait active:scale-[0.97] motion-reduce:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0";
/** The design's `btn-secondary`. */
const secondary = cn(
  buttonBase,
  "border-border-strong bg-surface shadow-card hover:border-input hover:bg-hover",
);
/** The design's `btn-primary`. */
const primary = cn(
  buttonBase,
  "border-transparent bg-primary text-primary-foreground hover:bg-primary-hover",
);
/** The design's `icon-btn icon-btn-sm`: bigger on a phone, for a finger. */
const iconButton =
  "inline-flex size-7 flex-none items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-9 [&_svg]:size-4";
const dialogContent =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[440px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[16px] border bg-surface text-foreground shadow-[0_28px_64px_-16px_rgba(16,24,40,.30),0_4px_12px_rgba(16,24,40,.08)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none dark:shadow-[0_30px_70px_-16px_rgba(0,0,0,.75)]";
const overlay =
  "fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none";

/**
 * Settings › Tagger, as the design's frames `Innstillinger` and `Tagger`:
 * every tag of the user's with how many tasks have it, the first four and
 * "Show all", each with Edit (name and colour) and Delete. A change is saved
 * at once on every board; the page is then read again, so the list, and the
 * board and the task when the user goes there, show it.
 */
export function TagsSetting({ tags }: { tags: TagRow[] | null }) {
  const t = useTranslations("Settings.tags");
  const router = useRouter();
  const [all, setAll] = useState(false);
  // What the last change was, said to a screen reader.
  const [said, setSaid] = useState("");
  const [focusAfter, setFocusAfter] = useState<FocusAfter | null>(null);
  // The last one done: a later read of the list moves the focus no more.
  const focused = useRef<FocusAfter | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // A tag just saved, until the list read again holds it by its new name.
  const [openFor, setOpenFor] = useState<{
    tagId: number;
    name: string;
  } | null>(null);

  // A new name can move the saved tag past the first four: then all are
  // shown, so that its Edit is there to go back to. Once only: a later read
  // of the list (the user comes back to the page) opens nothing.
  if (openFor !== null && tags !== null) {
    const at = tags.findIndex(({ id }) => id === openFor.tagId);
    if (at === -1) setOpenFor(null);
    else if (tags[at].name === openFor.name) {
      if (at >= firstRows && !all) setAll(true);
      setOpenFor(null);
    }
  }

  // The dialog closes when the action answers; the list read again comes
  // later, streamed, however late. Until it is here the row is still drawn,
  // so the focus moves only once the list no longer holds the tag (a delete),
  // or holds it by its new name (a save).
  useEffect(() => {
    if (focusAfter === null || focused.current === focusAfter) return;
    if (tags === null) return;
    const at = tags.findIndex(({ id }) => id === focusAfter.tagId);
    if (focusAfter.after === "removed") {
      if (at !== -1) return;
      if (movedOn(listRef.current)) {
        focused.current = focusAfter;
        return;
      }
      // The Delete of the row that took its place, else the one before's,
      // else the text that says there are no tags.
      const buttons = [
        ...(listRef.current?.querySelectorAll<HTMLButtonElement>(
          "button[data-delete]",
        ) ?? []),
      ];
      const next = buttons[Math.min(focusAfter.index, buttons.length - 1)];
      (next ?? document.getElementById("tags-empty"))?.focus();
      focused.current = focusAfter;
      return;
    }
    // Deleted elsewhere meanwhile: nothing to go back to.
    if (at === -1) {
      focused.current = focusAfter;
      return;
    }
    if (tags[at].name !== focusAfter.name) return;
    const edit = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-tag-id="${focusAfter.tagId}"] button[data-edit]`,
    );
    if (!edit) return;
    if (!movedOn(listRef.current)) edit.focus();
    focused.current = focusAfter;
  }, [focusAfter, tags, all]);

  if (tags === null) {
    return (
      <SettingsCard className="flex-row flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t("unread")}</p>
        <button
          type="button"
          className={secondary}
          onClick={() => router.refresh()}
        >
          {t("retry")}
        </button>
      </SettingsCard>
    );
  }

  const shown = all ? tags : tags.slice(0, firstRows);

  return (
    <SettingsCard className={cn(tags.length > 0 && "gap-0 p-1.5")}>
      {tags.length === 0 ? (
        // Where the focus goes when the last tag is deleted.
        <p
          id="tags-empty"
          tabIndex={-1}
          className="text-sm text-muted-foreground outline-none"
        >
          {t("empty")}
        </p>
      ) : (
        <>
          <ul ref={listRef} aria-label={t("list")} className="flex flex-col">
            {shown.map((tag, index) => (
              <li
                key={tag.id}
                data-tag-id={tag.id}
                className="flex h-11 min-w-0 items-center gap-2.5 rounded-[9px] pr-1.5 pl-3 text-sm font-medium hover:bg-hover max-md:h-12"
              >
                <span
                  aria-hidden="true"
                  data-slot="tag-dot"
                  className={cn(
                    "size-3 flex-none rounded-[4px]",
                    tagDot[tag.tone],
                  )}
                />
                {/* Cut with an ellipsis when long: the whole name is still the
                    text, for a screen reader, and in the dialogs. */}
                <span data-slot="tag-name" className="min-w-0 truncate">
                  {tag.name}
                </span>
                <span className="ml-auto flex-none pl-2 text-xs text-muted-foreground tabular-nums">
                  {t("count", { count: tag.taskCount })}
                </span>
                <EditTag
                  tag={tag}
                  className={iconButton}
                  onSaved={(name) => {
                    setSaid(t("saved", { name }));
                    setFocusAfter({ after: "saved", tagId: tag.id, name });
                    setOpenFor({ tagId: tag.id, name });
                  }}
                  onGone={() => {
                    setSaid(t("errors.gone"));
                    setFocusAfter({ after: "removed", tagId: tag.id, index });
                  }}
                />
                <DeleteTag
                  tag={tag}
                  className={iconButton}
                  onDeleted={() => {
                    setSaid(t("deleted", { name: tag.name }));
                    setFocusAfter({ after: "removed", tagId: tag.id, index });
                  }}
                />
              </li>
            ))}
          </ul>
          {tags.length > firstRows && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => {
                setAll(!all);
                // The user moves on: a tag saved just now neither opens the
                // list nor takes the focus.
                setOpenFor(null);
                setFocusAfter(null);
              }}
              className="mx-1.5 mt-1 mb-0.5 inline-flex h-8 items-center gap-1.5 self-start rounded-md px-2.5 text-[13px] font-medium text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-10 [&_svg]:size-4"
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "transition-transform motion-reduce:transition-none",
                  all && "rotate-180",
                )}
              />
              {all ? t("showFewer") : t("showAll", { count: tags.length })}
            </button>
          )}
        </>
      )}
      {/* One live region for both: when the last tag goes, the list goes,
          and this one stays, so what it now says is announced. */}
      <p
        role="status"
        className={cn(
          "text-[13px] text-muted-foreground empty:hidden",
          tags.length > 0 && "px-3 pt-1 pb-2",
        )}
      >
        {said}
      </p>
    </SettingsCard>
  );
}

/**
 * The user has put the focus elsewhere on the page while the list was read
 * again: it stays there. Not moved on: the focus is nowhere (on the body,
 * where it falls when the row or the dialog goes), in the list, or in the
 * dialog of the change, which may still be closing when the list comes. A tag
 * dialog the user has opened since is somewhere else: it keeps the focus.
 */
function movedOn(list: HTMLElement | null) {
  const now = document.activeElement;
  return (
    now !== null &&
    now !== document.body &&
    !list?.contains(now) &&
    now.closest("[data-tags-dialog][data-state=closed]") === null
  );
}

type EditError = TagNameProblem | Exclude<TagRefusal, "taken"> | "taken";

/**
 * Edit, and its dialog (the design's `Dialoger`, "Gi nytt navn": Save is the
 * main button, Enter saves, Escape cancels): the name and one of the eight
 * colours. Only what changed is sent. A name the user has on another tag is
 * said on the field; nothing is merged.
 */
function EditTag({
  tag,
  className,
  onSaved,
  onGone,
}: {
  tag: TagRow;
  className: string;
  onSaved: (name: string) => void;
  /** The tag was deleted elsewhere: the list is read again without it. */
  onGone: () => void;
}) {
  const t = useTranslations("Settings.tags");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tag.name);
  const [tone, setTone] = useState<TagTone>(tag.tone);
  const [error, setError] = useState<{ kind: EditError; name: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);
  const gone = useRef(false);
  const id = useId();
  const onName =
    error !== null &&
    ["blank", "long", "invalid", "taken"].includes(error.kind);

  function openChange(next: boolean) {
    // While the change is on its way, the dialog stays: its answer matters.
    if (pending) return;
    setOpen(next);
    if (next) {
      setName(tag.name);
      setTone(tag.tone);
      setError(null);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const problem = tagNameProblemFor(tag, name);
    if (problem) {
      setError({ kind: problem, name });
      nameRef.current?.focus();
      return;
    }
    const change = tagChangeOf(tag, { name, tone });
    if (!change) {
      setOpen(false);
      return;
    }
    setError(null);
    startTransition(async () => {
      let result: ChangeTagResult;
      try {
        result = await changeTagAction(change, locale);
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action: it may be saved.
        unstable_rethrow(error);
        console.error("Changing a tag failed.", error);
        result = { status: "unknown" };
        // The action could not read the page again: the text says it is.
        router.refresh();
      }
      if (result.status === "saved") {
        setOpen(false);
        onSaved(result.name);
        return;
      }
      if (result.status === "gone") {
        // Its row goes when the list is read again, and the dialog with it.
        gone.current = true;
        setOpen(false);
        onGone();
        return;
      }
      setError({ kind: result.status, name: change.name ?? tag.name });
      if (result.status === "taken") {
        nameRef.current?.focus();
        nameRef.current?.select();
      }
    });
  }

  const errorText =
    error &&
    (error.kind === "taken"
      ? t("errors.taken", { name: error.name.trim() })
      : t(`errors.${error.kind}`));

  return (
    <DialogPrimitive.Root open={open} onOpenChange={openChange}>
      <DialogPrimitive.Trigger
        data-edit=""
        className={className}
        aria-label={t("edit", { name: tag.name })}
        title={t("edit", { name: tag.name })}
      >
        <Pencil aria-hidden="true" />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={overlay} />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => pending && event.preventDefault()}
          onPointerDownOutside={(event) => pending && event.preventDefault()}
          // The row is gone: the list moves the focus on.
          onCloseAutoFocus={(event) => gone.current && event.preventDefault()}
          // The name first, selected, ready to be typed over.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            nameRef.current?.focus();
            nameRef.current?.select();
          }}
          data-tags-dialog=""
          className={dialogContent}
        >
          <form method="post" noValidate onSubmit={submit}>
            <div className="px-6 pt-[22px]">
              <DialogPrimitive.Title className="text-lg/[26px] font-semibold tracking-[-0.01em]">
                {t("editTitle")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-sm/[21px] text-muted-foreground">
                {t("editText")}
              </DialogPrimitive.Description>
            </div>
            <div className="flex flex-col gap-5 px-6 pt-[18px]">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label
                  htmlFor={`${id}-name`}
                  className="text-[13px]/4 font-medium"
                >
                  {t("name")}
                </label>
                <input
                  ref={nameRef}
                  id={`${id}-name`}
                  name="name"
                  autoComplete="off"
                  value={name}
                  readOnly={pending}
                  // Room for a name that is too long, so the error can say so.
                  maxLength={maxTagNameLength * 4}
                  aria-invalid={onName || undefined}
                  aria-describedby={onName ? `${id}-error` : `${id}-hint`}
                  onChange={(event) => {
                    setName(event.currentTarget.value);
                    if (onName) setError(null);
                  }}
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/25 md:text-sm"
                />
                {onName ? (
                  // An alert as well: the field keeps the focus.
                  <p
                    id={`${id}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errorText}
                  </p>
                ) : (
                  <p
                    id={`${id}-hint`}
                    className="text-xs text-muted-foreground"
                  >
                    {t("nameHint")}
                  </p>
                )}
              </div>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-[13px]/4 font-medium">
                  {t("color")}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {tagTones.map((one) => (
                    <label
                      key={one}
                      title={t(`tones.${one}`)}
                      className={cn(
                        "relative flex size-9 cursor-pointer items-center justify-center rounded-[10px] border-2 border-transparent has-checked:border-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-surface",
                      )}
                    >
                      <input
                        type="radio"
                        name="color"
                        value={one}
                        checked={tone === one}
                        disabled={pending}
                        aria-label={t(`tones.${one}`)}
                        onChange={() => setTone(one)}
                        // Over the swatch, unseen: a click on the swatch is
                        // a click on the radio.
                        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[8px] opacity-0"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-6 items-center justify-center rounded-[6px] text-surface",
                          tagDot[one],
                        )}
                      >
                        {tone === one && (
                          <Check className="size-4" strokeWidth={3} />
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
                <span>{t("preview")}</span>
                <span
                  className={cn(
                    "inline-flex h-6 max-w-full min-w-0 items-center truncate rounded-full px-2 text-xs/6 font-medium",
                    tagColour[tone],
                  )}
                >
                  {name.trim() || tag.name}
                </span>
              </div>
              {error && !onName && (
                <p role="alert" className="text-sm text-destructive">
                  {errorText}
                </p>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 px-6 pt-[18px] pb-[22px] sm:flex-row sm:justify-end">
              <DialogPrimitive.Close
                aria-disabled={pending || undefined}
                onClick={(event) => pending && event.preventDefault()}
                className={secondary}
              >
                {t("cancel")}
              </DialogPrimitive.Close>
              <button
                type="submit"
                aria-disabled={pending || undefined}
                className={primary}
              >
                {pending && <Spinner aria-hidden="true" />}
                {pending ? t("saving") : t("save")}
              </button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Delete, and its dialog (the design's `Dialoger`, "Slett tavla"): red only
 * here, the focus starts on Cancel, Escape closes it. It says how many tasks
 * have the tag; the tasks stay.
 */
function DeleteTag({
  tag,
  className,
  onDeleted,
}: {
  tag: TagRow;
  className: string;
  onDeleted: () => void;
}) {
  const t = useTranslations("Settings.tags");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<TagRefusal | null>(null);
  const [pending, startTransition] = useTransition();
  const deleted = useRef(false);

  function openChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) setError(null);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    startTransition(async () => {
      let result: DeleteTagResult;
      try {
        result = await deleteTagAction(tag.id, locale);
      } catch (error) {
        unstable_rethrow(error);
        console.error("Deleting a tag failed.", error);
        result = { status: "unknown" };
        // The action could not read the page again: the text says it is.
        router.refresh();
      }
      if (result.status === "deleted" || result.status === "gone") {
        deleted.current = true;
        setOpen(false);
        onDeleted();
        return;
      }
      setError(result.status);
    });
  }

  const errorText =
    error === "failed" || error === "rejected"
      ? t("errors.deleteFailed")
      : error === "unknown"
        ? t("errors.deleteUnknown")
        : error && t(`errors.${error === "taken" ? "failed" : error}`);

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={openChange}>
      <AlertDialogPrimitive.Trigger
        data-delete=""
        className={className}
        aria-label={t("delete", { name: tag.name })}
        title={t("delete", { name: tag.name })}
      >
        <Trash2 aria-hidden="true" />
      </AlertDialogPrimitive.Trigger>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={overlay} />
        <AlertDialogPrimitive.Content
          onEscapeKeyDown={(event) => pending && event.preventDefault()}
          // The row is gone after a delete: the list moves the focus on.
          onCloseAutoFocus={(event) =>
            deleted.current && event.preventDefault()
          }
          data-tags-dialog=""
          className={dialogContent}
        >
          <form method="post" noValidate onSubmit={submit}>
            <div className="flex items-start gap-3.5 px-6 pt-[22px]">
              <span className="flex size-10 flex-none items-center justify-center rounded-[12px] bg-destructive-tint text-destructive">
                <Trash2 aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <AlertDialogPrimitive.Title className="text-lg/[26px] font-semibold tracking-[-0.01em] break-words">
                  {t("deleteTitle", { name: tag.name })}
                </AlertDialogPrimitive.Title>
                <AlertDialogPrimitive.Description className="mt-1 text-sm/[21px] text-muted-foreground">
                  {t("deleteText", { count: tag.taskCount })}
                </AlertDialogPrimitive.Description>
              </div>
            </div>
            {errorText && (
              <p role="alert" className="px-6 pt-4 text-sm text-destructive">
                {errorText}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 px-6 pt-[18px] pb-[22px] sm:flex-row sm:justify-end">
              <AlertDialogPrimitive.Cancel
                aria-disabled={pending || undefined}
                onClick={(event) => pending && event.preventDefault()}
                className={secondary}
              >
                {t("cancel")}
              </AlertDialogPrimitive.Cancel>
              {/* A submit button, not the dialog's Action: that one closes
                  the dialog before the answer comes. */}
              <button
                type="submit"
                aria-disabled={pending || undefined}
                className={cn(
                  buttonBase,
                  "border-transparent bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:bg-[color-mix(in_srgb,var(--destructive)_86%,#000)]",
                )}
              >
                {pending && <Spinner aria-hidden="true" />}
                {pending ? t("deleting") : t("confirmDelete")}
              </button>
            </div>
          </form>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
