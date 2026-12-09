"use client";

import { CalendarDays, MessageSquare, Paperclip } from "lucide-react";
import { useTranslations } from "next-intl";

import type { TagTone } from "@/lib/board/columns";
import type { Priority } from "@/lib/board/schema";
import type { CardView } from "@/lib/board/view";
import { cn } from "@/lib/utils";

const tagColour: Record<TagTone, string> = {
  blue: "bg-tg-blue text-tg-blue-foreground",
  teal: "bg-tg-teal text-tg-teal-foreground",
  green: "bg-tg-green text-tg-green-foreground",
  amber: "bg-tg-amber text-tg-amber-foreground",
  red: "bg-tg-red text-tg-red-foreground",
  pink: "bg-tg-pink text-tg-pink-foreground",
  violet: "bg-tg-violet text-tg-violet-foreground",
  grey: "bg-tg-grey text-tg-grey-foreground",
};

// How many of the three bars are lit, and in which colour.
const priorityBars: Record<Priority, { lit: number; colour: string }> = {
  LOW: { lit: 1, colour: "bg-muted-foreground" },
  MEDIUM: { lit: 2, colour: "bg-warning-text" },
  HIGH: { lit: 3, colour: "bg-destructive-text" },
};
const barHeights = ["h-[5px]", "h-2", "h-3"];

function PriorityBars({ priority }: { priority: Priority }) {
  const t = useTranslations("Board.priority");
  const { lit, colour } = priorityBars[priority];
  return (
    <span
      role="img"
      aria-label={t("label", { level: t(priority) })}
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
        due.state === "overdue" && "text-destructive-text bg-destructive-tint",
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
  count: number;
  spoken: string;
}) {
  return (
    <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{spoken}</span>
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
    card.commentCount > 0 ||
    card.attachmentCount > 0;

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
          </div>
        </div>
      )}
    </article>
  );
}
