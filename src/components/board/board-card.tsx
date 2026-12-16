"use client";

import {
  CalendarDays,
  ListChecks,
  MessageSquare,
  Paperclip,
  UserRound,
} from "lucide-react";
import { useTranslations } from "next-intl";

import type { TagTone } from "@/lib/board/columns";
import type { Priority } from "@/lib/board/schema";
import type { CardView } from "@/lib/board/view";
import { cn } from "@/lib/utils";

export const tagColour: Record<TagTone, string> = {
  blue: "bg-tg-blue text-tg-blue-foreground",
  teal: "bg-tg-teal text-tg-teal-foreground",
  green: "bg-tg-green text-tg-green-foreground",
  amber: "bg-tg-amber text-tg-amber-foreground",
  red: "bg-tg-red text-tg-red-foreground",
  pink: "bg-tg-pink text-tg-pink-foreground",
  violet: "bg-tg-violet text-tg-violet-foreground",
  grey: "bg-tg-grey text-tg-grey-foreground",
};

/**
 * A tag's colour as a dot or a swatch, as the design's `.d-*`: the tone's text
 * colour, which stands out from the card and the menu in both themes (at
 * least 3:1, `tag-dot-contrast.test.ts`). The chip's own background is too
 * close to the card in the dark theme to be seen as a dot.
 */
export const tagDot: Record<TagTone, string> = {
  blue: "bg-tg-blue-foreground",
  teal: "bg-tg-teal-foreground",
  green: "bg-tg-green-foreground",
  amber: "bg-tg-amber-foreground",
  red: "bg-tg-red-foreground",
  pink: "bg-tg-pink-foreground",
  violet: "bg-tg-violet-foreground",
  grey: "bg-tg-grey-foreground",
};

// How many of the three bars are lit, and in which colour.
const priorityBars: Record<Priority, { lit: number; colour: string }> = {
  LOW: { lit: 1, colour: "bg-muted-foreground" },
  MEDIUM: { lit: 2, colour: "bg-warning-text" },
  HIGH: { lit: 3, colour: "bg-destructive" },
};
const barHeights = ["h-[5px]", "h-2", "h-3"];

/** Three bars, as many lit as the priority is high. Said, unless `decorative`. */
export function PriorityBars({
  priority,
  decorative = false,
}: {
  priority: Priority;
  /** When the level is written next to the bars. */
  decorative?: boolean;
}) {
  const t = useTranslations("Board.priority");
  const { lit, colour } = priorityBars[priority];
  return (
    <span
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": t("label", { level: t(priority) }) })}
      className="inline-flex h-3 items-end gap-0.5"
    >
      {barHeights.map((height, index) => (
        <i
          key={height}
          className={cn(
            "block w-[3px] rounded-[1px]",
            height,
            index < lit ? colour : "bg-border-strong",
          )}
        />
      ))}
    </span>
  );
}

function Due({ due }: { due: NonNullable<CardView["due"]> }) {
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
        "inline-flex h-[22px] items-center gap-1 rounded-md px-[7px] text-xs font-medium whitespace-nowrap text-muted-foreground",
        due.state === "overdue" && "bg-destructive-tint text-destructive",
        today && "bg-warning-tint text-warning-text",
      )}
    >
      <CalendarDays aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{today ? t("today") : due.label}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

function Count({
  icon: Icon,
  count,
  spoken,
}: {
  icon: typeof MessageSquare;
  count: number | string;
  spoken: string;
}) {
  return (
    <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
      <Icon aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

/**
 * Who the card is assigned to: their initials, or a figure when they have no
 * name. The name is said, and shown on hover.
 */
function Assignee({
  assignee,
}: {
  assignee: NonNullable<CardView["assignee"]>;
}) {
  const t = useTranslations("Board");
  return (
    <span
      title={assignee.name || undefined}
      className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-primary text-[10px] font-semibold tracking-[0.02em] text-primary-foreground"
    >
      {assignee.initials ? (
        <span aria-hidden="true">{assignee.initials}</span>
      ) : (
        <UserRound aria-hidden="true" className="size-3.5" />
      )}
      <span className="sr-only">
        {assignee.name
          ? t("assignee", { name: assignee.name })
          : t("assigneeUnnamed")}
      </span>
    </span>
  );
}

/** A card on the board: what it is called, its tags, when it is due. */
export function BoardCard({ card, done }: { card: CardView; done: boolean }) {
  const t = useTranslations("Board");
  const titleId = `card-${card.id}-title`;
  const hasMeta =
    card.due ||
    card.priority ||
    card.checklist.total > 0 ||
    card.commentCount > 0 ||
    card.attachmentCount > 0 ||
    card.assignee;

  return (
    <article
      aria-labelledby={titleId}
      className="flex w-full flex-col gap-2.5 rounded-[10px] border border-card-border bg-card p-3 text-left shadow-card"
    >
      <h3
        id={titleId}
        className={cn(
          "line-clamp-2 text-sm/5 font-medium text-foreground",
          done &&
            "text-muted-foreground line-through decoration-muted-foreground/60",
        )}
      >
        {card.title}
      </h3>
      {card.tags.length > 0 && (
        <ul aria-label={t("tags")} className="flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <li
              key={tag.id}
              className={cn(
                "inline-flex h-5 items-center rounded-full px-2 text-xs/5 font-medium whitespace-nowrap",
                tagColour[tag.tone],
              )}
            >
              {tag.name}
            </li>
          ))}
        </ul>
      )}
      {hasMeta && (
        <div className="flex min-h-[22px] items-center gap-2.5">
          {card.due && <Due due={card.due} />}
          <div className="ml-auto flex items-center gap-2">
            {card.checklist.total > 0 && (
              <Count
                icon={ListChecks}
                count={`${card.checklist.done}/${card.checklist.total}`}
                spoken={t("checklist", card.checklist)}
              />
            )}
            {card.commentCount > 0 && (
              <Count
                icon={MessageSquare}
                count={card.commentCount}
                spoken={t("comments", { count: card.commentCount })}
              />
            )}
            {card.attachmentCount > 0 && (
              <Count
                icon={Paperclip}
                count={card.attachmentCount}
                spoken={t("attachments", { count: card.attachmentCount })}
              />
            )}
            {card.priority && <PriorityBars priority={card.priority} />}
            {card.assignee && <Assignee assignee={card.assignee} />}
          </div>
        </div>
      )}
    </article>
  );
}
