"use client";

import { FileWarning, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useId, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { editorStartOf } from "@/lib/rich-text/editor-text";
import type { TaskView } from "@/lib/task/view";

import type { TextState } from "./rich-text-editor";
import { Description } from "./task-details";
import { TextLoading } from "./text-loading";

// The task's one text field. It reads as the server's sanitised render until
// the user edits it; then Tiptap (loaded only then) takes its place, starting
// from that same render. What is edited is saved with the panel's Save.

const loadEditor = () => import("./rich-text-editor");
const RichTextEditor = dynamic(loadEditor, {
  ssr: false,
  loading: () => <TextLoading />,
});

/**
 * The text being edited: `source` is what the editor was given, `start` what
 * it made of it (null until it has), `state` what it holds now.
 */
export type TextEdit = {
  source: string;
  start: string | null;
  state: TextState | null;
};

/** True when the editor holds something else than it started with. */
export function isTextChanged(edit: TextEdit | null): edit is TextEdit & {
  state: TextState;
} {
  return (
    edit !== null &&
    edit.start !== null &&
    edit.state !== null &&
    edit.state.html !== edit.start
  );
}

export function TaskText({
  task,
  edit,
  onEdit,
  onStart,
  onChange,
}: {
  task: TaskView;
  edit: TextEdit | null;
  /** The user wants to edit the text, from `source`. */
  onEdit: (source: string) => void;
  onStart: (state: TextState) => void;
  onChange: (state: TextState) => void;
}) {
  const t = useTranslations("TaskPanel.text");
  const headingId = useId();
  const foldedId = useId();
  // A text the read view does not show cannot be edited either. Worked out
  // once for the task, not on each key the editor sends up.
  const { description, text } = task;
  const source = useMemo(
    () => editorStartOf({ description, text }),
    [description, text],
  );
  // Shown, but too long to edit: the read view says nothing of it.
  const tooLongToEdit =
    source === null && (text === null || text.kind === "html");
  const open = () => {
    if (source !== null) onEdit(source);
  };

  if (edit) {
    return (
      <Description
        task={task}
        headingId={headingId}
        editor={
          <RichTextEditor
            start={edit.source}
            labelledBy={headingId}
            describedBy={task.description !== null ? foldedId : undefined}
            onReady={onStart}
            onChange={onChange}
            footer={
              task.description !== null && (
                <p
                  id={foldedId}
                  className="mt-1.5 text-xs text-muted-foreground"
                >
                  {t("folded")}
                </p>
              )
            }
          />
        }
      />
    );
  }
  return (
    <div
      // A click on the text edits it; a link in it still opens, and text
      // being selected stays selected.
      onClick={(event) => {
        const target = event.target as Element;
        if (target.closest("a, button")) return;
        if (!target.closest("[data-task-text]")) return;
        if (window.getSelection()?.isCollapsed === false) return;
        open();
      }}
    >
      <Description
        task={task}
        headingId={headingId}
        action={
          source !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-text-edit=""
              className="-my-1 h-7 gap-1.5 px-2 text-[13px] text-muted-foreground max-md:h-10"
              onPointerEnter={() => void loadEditor()}
              onFocus={() => void loadEditor()}
              onClick={open}
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              {t("edit")}
            </Button>
          )
        }
      />
      {tooLongToEdit && (
        <p
          data-task-text-too-long=""
          className="mt-1.5 flex items-start gap-2 text-sm text-muted-foreground"
        >
          <FileWarning aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          {t("tooLongToEdit")}
        </p>
      )}
    </div>
  );
}
