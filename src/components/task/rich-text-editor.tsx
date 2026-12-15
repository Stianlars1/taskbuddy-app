"use client";

import {
  type Editor,
  EditorContent,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import {
  Bold,
  Heading,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";
import type { EditorView } from "@tiptap/pm/view";
import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { textExtensions } from "@/lib/rich-text/editor-schema";
import { contentOf } from "@/lib/rich-text/editor-text";
import { linkAddress } from "@/lib/rich-text/link";

import { TextLoading } from "./text-loading";

// The task's text, edited with Tiptap. Loaded only when the user edits the
// text (task-text.tsx). It holds only what the read view shows, and never an
// image (editor-schema.ts). What it says to the form: its HTML as it is now,
// and what Save sends for it (null when it holds no text).

export type TextState = { html: string; content: string | null };

const stateOf = (editor: Editor): TextState => {
  const html = editor.getHTML();
  return { html, content: contentOf(html, editor.getText()) };
};

const buttonClass =
  "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:bg-selected aria-pressed:text-foreground data-[state=open]:bg-hover max-md:size-10";

function Mark({
  icon: Icon,
  label,
  keys,
  pressed,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  /** The shortcut, as the label's tooltip says it. */
  keys?: string;
  pressed: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={keys ? `${label} (${keys})` : label}
      className={buttonClass}
      // The editor keeps its selection: the press acts on it, then the
      // editor has the focus again.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      <Icon aria-hidden="true" className="size-4" />
    </button>
  );
}

function LinkButton({ editor }: { editor: Editor }) {
  const t = useTranslations("TaskPanel.text");
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [invalid, setInvalid] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const active = useEditorState({
    editor,
    selector: ({ editor }) => editor.isActive("link"),
  });

  function apply() {
    const link = linkAddress(address);
    if (!link) {
      setInvalid(true);
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !editor.isActive("link")) {
      // Nothing chosen: the address goes in as its own text.
      chain
        .insertContent({
          type: "text",
          text: address.trim(),
          marks: [{ type: "link", attrs: { href: link.href } }],
        })
        .run();
    } else {
      chain.setLink({ href: link.href }).run();
    }
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setAddress(editor.getAttributes("link").href ?? "");
          setInvalid(false);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("link")}
          aria-pressed={active}
          title={t("link")}
          className={buttonClass}
          data-text-tool="link"
        >
          <Link2 aria-hidden="true" className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80"
        // No closing animation: while it ran, the content stayed mounted.
        // Opened again in that time, it kept the old focus (the address
        // got none), and the text got its focus back only at the end.
        // Closed, it now goes at once and the text has the focus.
        style={open ? undefined : { animation: "none" }}
        aria-label={t("link")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        {/* Not a <form>: the panel is one, and a submit would reach it. */}
        <label htmlFor={inputId} className="text-[13px] font-medium">
          {t("linkAddress")}
        </label>
        <Input
          id={inputId}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          value={address}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => {
            setAddress(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              apply();
            }
          }}
        />
        {invalid && (
          <p id={errorId} role="alert" className="text-[13px] text-destructive">
            {t("linkInvalid")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {active && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                editor
                  .chain()
                  .focus()
                  .extendMarkRange("link")
                  .unsetLink()
                  .run();
                setOpen(false);
              }}
            >
              {t("linkRemove")}
            </Button>
          )}
          <Button type="button" size="sm" onClick={apply}>
            {t("linkApply")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const Separator = () => (
  <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
);

const buttonsOf = (toolbar: Element) => [
  ...toolbar.querySelectorAll<HTMLButtonElement>("button"),
];

/**
 * A toolbar is one stop for Tab; the arrows, Home and End move along it (the
 * WAI-ARIA toolbar pattern).
 */
function moveAlong(event: React.KeyboardEvent<HTMLDivElement>) {
  const buttons = buttonsOf(event.currentTarget);
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const to = {
    ArrowRight: (at + 1) % buttons.length,
    ArrowLeft: (at - 1 + buttons.length) % buttons.length,
    Home: 0,
    End: buttons.length - 1,
  }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  buttons[to].focus();
}

function TextToolbar({
  editor,
  toolbar,
}: {
  editor: Editor;
  toolbar: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations("TaskPanel.text");
  const marks = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      // Any level: old texts have h1 and h3 too.
      heading: editor.isActive("heading"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
    }),
  });
  const chain = () => editor.chain().focus();
  // Tab stops at the first button until another has been in focus.
  useEffect(() => {
    if (!toolbar.current) return;
    buttonsOf(toolbar.current).forEach((button, index) => {
      button.tabIndex = index === 0 ? 0 : -1;
    });
  }, [toolbar]);
  const mod =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.userAgent)
      ? "⌘"
      : "Ctrl+";
  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label={t("toolbar")}
      aria-orientation="horizontal"
      onKeyDown={moveAlong}
      onFocus={(event) => {
        // The button last in focus is the one Tab comes back to. React's
        // focus events bubble through portals: focus in the link popover
        // (its address, its buttons) reaches here too, and is no button of
        // the toolbar's.
        const target = event.target as Element;
        const buttons = buttonsOf(event.currentTarget);
        if (!buttons.some((button) => button === target)) return;
        for (const button of buttons) {
          button.tabIndex = button === target ? 0 : -1;
        }
      }}
      className="flex flex-wrap items-center gap-0.5 rounded-t-lg border border-b-0 border-input bg-surface px-1 py-1"
    >
      <Mark
        icon={Bold}
        label={t("bold")}
        keys={`${mod}B`}
        pressed={marks.bold}
        onPress={() => chain().toggleBold().run()}
      />
      <Mark
        icon={Italic}
        label={t("italic")}
        keys={`${mod}I`}
        pressed={marks.italic}
        onPress={() => chain().toggleItalic().run()}
      />
      <Mark
        icon={Heading}
        label={t("heading")}
        pressed={marks.heading}
        // A heading of any level becomes a paragraph; a paragraph, an h2.
        onPress={() =>
          marks.heading
            ? chain().setParagraph().run()
            : chain().setHeading({ level: 2 }).run()
        }
      />
      <Separator />
      <Mark
        icon={List}
        label={t("bulletList")}
        pressed={marks.bulletList}
        onPress={() => chain().toggleBulletList().run()}
      />
      <Mark
        icon={ListOrdered}
        label={t("orderedList")}
        pressed={marks.orderedList}
        onPress={() => chain().toggleOrderedList().run()}
      />
      <Separator />
      <LinkButton editor={editor} />
    </div>
  );
}

/** The text field: its toolbar, then the text. */
export default function RichTextEditor({
  start,
  labelledBy,
  describedBy,
  onReady,
  onChange,
  footer,
}: {
  /** The HTML it starts with (editor-text.ts's editorStartOf). */
  start: string;
  /** The id of what names the field (the section's heading). */
  labelledBy: string;
  describedBy?: string;
  /** Its state as it starts: what an unchanged text looks like. */
  onReady: (state: TextState) => void;
  onChange: (state: TextState) => void;
  footer?: ReactNode;
}) {
  const t = useTranslations("TaskPanel.text");
  const toolbar = useRef<HTMLDivElement>(null);
  const placeholder = t("placeholder");
  // The same objects from render to render: the editor compares its options
  // on each one, and sets them again when they differ.
  const extensions = useMemo(() => textExtensions(placeholder), [placeholder]);
  const editorProps = useMemo(
    () => ({
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": labelledBy,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        "aria-keyshortcuts": "Alt+F10",
        "data-task-text-editor": "",
        class:
          "rich-text min-h-28 rounded-b-lg border border-input px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:min-h-36",
      },
      handleKeyDown: (view: EditorView, event: KeyboardEvent) => {
        // To the toolbar, as in other editors.
        if (event.altKey && event.key === "F10") {
          const buttons = toolbar.current ? buttonsOf(toolbar.current) : [];
          (
            buttons.find(({ tabIndex }) => tabIndex === 0) ?? buttons[0]
          )?.focus();
          return true;
        }
        // Save from the text, as Enter does from the title.
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          view.dom.closest("form")?.requestSubmit();
          return true;
        }
        return false;
      },
    }),
    [labelledBy, describedBy],
  );
  const editor = useEditor({
    extensions,
    content: start,
    immediatelyRender: false,
    // The toolbar reads what it needs with useEditorState.
    shouldRerenderOnTransaction: false,
    autofocus: "end",
    editorProps,
    onCreate: ({ editor }) => onReady(stateOf(editor)),
    onUpdate: ({ editor }) => onChange(stateOf(editor)),
  });

  if (!editor) return <TextLoading />;
  return (
    <div className="flex flex-col">
      <TextToolbar editor={editor} toolbar={toolbar} />
      <EditorContent editor={editor} />
      {footer}
    </div>
  );
}
