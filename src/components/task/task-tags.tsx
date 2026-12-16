"use client";

import { Plus, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { useId, useState } from "react";

import { tagColour, tagDot } from "@/components/board/board-card";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { tagTone } from "@/lib/board/columns";
import { maxTags } from "@/lib/task/edit";
import { addTag, tagSuggestions } from "@/lib/task/tags";
import type { TaskView } from "@/lib/task/view";
import { cn } from "@/lib/utils";
import {
  type TagSuggestion,
  tagSuggestionsAction,
} from "@/server/tags/actions";

type Problem = "invalid" | "there" | "full";

/**
 * The task's tags, by name, behind the form's Save like its other fields: a
 * chip with a remove button for each, and a list to add one from the user's
 * tags or by a new name. A tag has the colour the user chose for it, else one
 * from its name.
 */
export function TagField({
  tags,
  saved,
  locale,
  onChange,
}: {
  /** The names as edited. */
  tags: string[];
  /** The task's tags as saved, with the colour the server gave them. */
  saved: TaskView["tags"];
  locale: string;
  onChange: (tags: string[]) => void;
}) {
  const t = useTranslations("TaskPanel.tags");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  // The user's tags, read the first time the list opens (again after a
  // failure). Until they are read nothing is added: a name typed meanwhile
  // could be one of them in another case, and saved as a second tag. When
  // they cannot be read, the field offers what is typed.
  const [list, setList] = useState<
    | { state: "unread" | "reading" | "failed" }
    | { state: "read"; tags: TagSuggestion[] }
  >({ state: "unread" });
  const reading = list.state === "reading";
  const known = list.state === "read" ? list.tags.map(({ name }) => name) : [];
  const problemId = useId();

  const toneOf = (name: string) =>
    saved.find((tag) => tag.name === name)?.tone ??
    (list.state === "read"
      ? list.tags.find((tag) => tag.name === name)?.tone
      : undefined) ??
    tagTone(name);

  function openList(next: boolean) {
    setOpen(next);
    setTyped("");
    setProblem(null);
    if (!next || reading || list.state === "read") return;
    setList({ state: "reading" });
    void (async () => {
      try {
        const tags = await tagSuggestionsAction(locale);
        setList(tags ? { state: "read", tags } : { state: "failed" });
      } catch (error) {
        // Not left reading: the field takes what is typed, and the next open
        // asks again. A redirect (to sign-in) goes on.
        setList({ state: "failed" });
        unstable_rethrow(error);
        console.error("Reading the tags failed.", error);
      }
    })();
  }

  function add(name: string) {
    if (reading) return;
    const result = addTag(tags, name, known);
    if (result.status !== "added") {
      setProblem(result.status);
      return;
    }
    onChange(result.tags);
    setOpen(false);
  }

  const suggestions = tagSuggestions(known, tags, typed);
  const name = typed.trim();
  const sameName = (one: string) =>
    one.toLocaleLowerCase() === name.toLocaleLowerCase();
  // Typed, and a tag the task has: said so, rather than offered.
  const onTask = name !== "" && tags.some(sameName);
  // A name to make: typed, and not one of the user's tags in any case.
  const offerNew = !reading && name !== "" && !onTask && !known.some(sameName);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 py-1">
      {tags.length > 0 && (
        <ul className="contents" aria-label={t("list")}>
          {tags.map((tag) => (
            <li
              key={tag}
              data-tag={tag}
              className={cn(
                "inline-flex h-6 max-w-full min-w-0 items-center gap-0.5 rounded-full pr-0.5 pl-2 text-xs/5 font-medium max-md:h-8",
                tagColour[toneOf(tag)],
              )}
            >
              <span className="truncate">{tag}</span>
              <button
                type="button"
                aria-label={t("remove", { name: tag })}
                title={t("remove", { name: tag })}
                onClick={() => onChange(tags.filter((one) => one !== tag))}
                className="inline-flex size-5 flex-none items-center justify-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:size-7 dark:hover:bg-white/15"
              >
                <XIcon aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tags.length < maxTags ? (
        <Popover open={open} onOpenChange={openList}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-field="tags-add"
              className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-input px-2 text-xs font-medium text-muted-foreground hover:border-border-strong hover:bg-hover hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:border-border-strong data-[state=open]:bg-hover max-md:h-8"
            >
              <Plus aria-hidden="true" className="size-3" />
              {tags.length === 0 ? t("addFirst") : t("add")}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-72 overflow-hidden p-0 max-md:w-[min(20rem,calc(100vw-2rem))]"
            aria-label={t("pick")}
          >
            <Command shouldFilter={false} loop>
              <CommandInput
                value={typed}
                onValueChange={(value) => {
                  setTyped(value);
                  setProblem(null);
                }}
                placeholder={t("placeholder")}
                aria-label={t("placeholder")}
                aria-invalid={problem !== null || undefined}
                aria-describedby={problem ? problemId : undefined}
                maxLength={1000}
              />
              <CommandList className="max-h-64">
                {suggestions.length > 0 && (
                  <CommandGroup heading={t("yours")}>
                    {suggestions.map((one) => (
                      <CommandItem
                        key={one}
                        value={`tag:${one}`}
                        onSelect={() => add(one)}
                      >
                        <span
                          aria-hidden="true"
                          data-slot="tag-dot"
                          className={cn(
                            "size-2.5 flex-none rounded-[3px]",
                            tagDot[toneOf(one)],
                          )}
                        />
                        <span className="min-w-0 truncate">{one}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {/* Last: the first item is the one Enter takes, and a tag the
                    user has wins over a new one ("øko" is Økonomi). */}
                {offerNew && (
                  <CommandGroup>
                    <CommandItem
                      value={`new:${name}`}
                      onSelect={() => add(name)}
                    >
                      <Plus aria-hidden="true" />
                      <span className="min-w-0 truncate">
                        {t("create", { name })}
                      </span>
                    </CommandItem>
                  </CommandGroup>
                )}
              </CommandList>
              {(problem ||
                reading ||
                (!offerNew && suggestions.length === 0)) && (
                <p
                  id={problemId}
                  role={problem ? "alert" : "status"}
                  className={cn(
                    "flex items-center gap-2 border-t border-border px-3 py-2.5 text-[13px]",
                    problem ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {problem ? (
                    t(`problems.${problem}`, { max: maxTags })
                  ) : reading ? (
                    <>
                      <Spinner aria-hidden="true" />
                      {t("loading")}
                    </>
                  ) : (
                    t(
                      onTask
                        ? "problems.there"
                        : list.state === "failed"
                          ? "unread"
                          : "typeToAdd",
                    )
                  )}
                </p>
              )}
            </Command>
          </PopoverContent>
        </Popover>
      ) : (
        <span className="text-xs text-muted-foreground">
          {t("problems.full", { max: maxTags })}
        </span>
      )}
    </div>
  );
}
