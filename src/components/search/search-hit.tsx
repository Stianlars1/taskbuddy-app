"use client";

import { Ban, CalendarDays } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment } from "react";

import { PriorityBars, tagColour } from "@/components/board/board-card";
import { StatusIcon } from "@/components/board/status-icon";
import { CommandItem, Kbd } from "@/components/ui/command";
import { type LaneTone, tagTone } from "@/lib/board/columns";
import {
  boardFor,
  type SearchStatusCode,
  titleParts,
} from "@/lib/search/query";
import type { Hit } from "@/lib/search/schema";
import { cn } from "@/lib/utils";

/** How many tags a row shows; the rest are counted. */
const shownTags = 2;

const toneOf: Partial<Record<SearchStatusCode, LaneTone>> = {
  CREATED: "created",
  IN_PROGRESS: "progress",
  PENDING: "pending",
  ON_HOLD: "hold",
  COMPLETED: "done",
};

/** The value cmdk knows a hit by. */
export const hitValue = (hit: Pick<Hit, "id">) => `task-${hit.id}`;

function Due({ due }: { due: NonNullable<Hit["due"]> }) {
  const t = useTranslations("Board.due");
  const today = due.state === "today";
  const spoken =
    due.state === "overdue"
      ? t("overdue", { date: due.label })
      : today
        ? t("dueToday")
        : t("due", { date: due.label });
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap",
        due.state === "overdue" && "font-medium text-destructive",
        today && "font-medium text-warning-text",
      )}
    >
      <CalendarDays aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{today ? t("today") : due.label}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

/**
 * One task found: its status, its title with what matched marked, when it is
 * due, its priority and tags, and the board it opens on. A task on no board is
 * shown, and cannot be opened: the panel lives on a board.
 */
export function SearchHit({
  hit,
  query,
  currentBoard,
  onOpen,
}: {
  hit: Hit;
  query: string;
  currentBoard: number | null;
  onOpen: (taskId: number, boardId: number) => void;
}) {
  const t = useTranslations("SearchPalette");
  const status = useTranslations("Board.status");
  const boardId = boardFor(
    hit.boards.map(({ id }) => id),
    currentBoard,
  );
  const boardName =
    boardId === null
      ? t("noBoard")
      : (hit.boards.find(({ id }) => id === boardId)?.name ?? "");
  const tone = hit.status ? toneOf[hit.status] : undefined;
  const more = hit.tags.length - shownTags;

  return (
    <CommandItem
      value={hitValue(hit)}
      disabled={boardId === null}
      onSelect={() => {
        if (boardId !== null) onOpen(hit.id, boardId);
      }}
      className="group"
    >
      {tone ? (
        <StatusIcon tone={tone} className="mt-0.5 self-start" />
      ) : (
        <Ban
          aria-hidden="true"
          className="mt-0.5 size-4 self-start text-muted-foreground"
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">
          {titleParts(hit.title, query).map((part, index) =>
            part.match ? (
              <mark
                key={index}
                // Not blue: marked text is not what is selected.
                className="rounded-[3px] bg-foreground/12 px-px font-semibold text-inherit"
              >
                {part.text}
              </mark>
            ) : (
              <Fragment key={index}>{part.text}</Fragment>
            ),
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground group-data-[selected=true]:text-selected-foreground">
          {hit.status && <span>{status(hit.status)}</span>}
          {/* On a phone the board is named here, not at the right. */}
          <span className="truncate md:hidden">{boardName}</span>
          {hit.due && <Due due={hit.due} />}
          {hit.priority && <PriorityBars priority={hit.priority} />}
          {hit.tags.length > 0 && (
            <span className="inline-flex min-w-0 items-center gap-1">
              {hit.tags.slice(0, shownTags).map((tag) => (
                <span
                  key={tag.id}
                  className={cn(
                    "max-w-32 truncate rounded px-1.5 py-px text-[11px] font-medium",
                    tagColour[tagTone(tag.name, tag.color)],
                  )}
                >
                  {tag.name}
                </span>
              ))}
              {more > 0 && (
                <span>
                  <span aria-hidden="true">+{more}</span>
                  <span className="sr-only">
                    {t("moreTags", { count: more })}
                  </span>
                </span>
              )}
            </span>
          )}
        </span>
      </span>
      <span className="hidden max-w-[35%] truncate text-xs text-muted-foreground group-data-[selected=true]:text-selected-foreground md:block">
        {boardName}
      </span>
      <Kbd
        aria-hidden="true"
        className="hidden group-data-[selected=true]:group-data-[disabled=false]:md:inline-flex"
      >
        ↵
      </Kbd>
    </CommandItem>
  );
}
