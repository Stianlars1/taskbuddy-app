"use client";

import { Inbox } from "lucide-react";
import { useTranslations } from "next-intl";

import type { LaneView } from "@/lib/board/view";

import { BoardCard } from "./board-card";
import { StatusIcon } from "./status-icon";

function Lane({ lane }: { lane: LaneView }) {
  const t = useTranslations("Board");
  const headingId = `lane-${lane.statusId}`;
  const count = lane.cards.length;

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-h-0 flex-col rounded-[14px] border border-lane-border bg-lane"
    >
      <div className="flex h-12 flex-none items-center gap-2 pr-2 pl-3.5">
        <StatusIcon tone={lane.tone} />
        <h2 id={headingId} className="text-sm font-semibold whitespace-nowrap">
          {t(`status.${lane.code}`)}
        </h2>
        <span
          aria-hidden="true"
          className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-card px-1.5 text-xs font-semibold text-muted-foreground tabular-nums shadow-[inset_0_0_0_1px_var(--card-border)]"
        >
          {count}
        </span>
        <span className="sr-only">{t("cardCount", { count })}</span>
      </div>
      {count > 0 ? (
        <ol className="flex flex-col gap-2 px-2 pt-0.5 pb-2">
          {lane.cards.map((card) => (
            <li key={card.id}>
              <BoardCard card={card} done={lane.code === "COMPLETED"} />
            </li>
          ))}
        </ol>
      ) : (
        <div className="mx-2 mt-0.5 mb-2 flex min-h-[180px] flex-1 flex-col items-center justify-center gap-2.5 rounded-[10px] border-[1.5px] border-dashed border-lane-border px-4 py-5 text-center">
          <span className="flex size-9 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
            <Inbox aria-hidden="true" className="size-4" />
          </span>
          <p className="max-w-[190px] text-[13px]/[18px] text-muted-foreground">
            {t(`empty.${lane.code}`)}
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * The table the lanes stand on. It scrolls sideways when they do not fit. It is
 * `relative` so that the screen-reader texts in it (absolute) are held inside
 * it: placed against the page, they made a phone's page scroll sideways.
 */
export function BoardLanes({ lanes }: { lanes: LaneView[] }) {
  return (
    <div className="relative mx-2 mb-4 flex-1 overflow-x-auto rounded-[18px] bg-table p-2 md:mx-4 md:p-4">
      <div className="grid min-h-full auto-cols-[minmax(16rem,1fr)] grid-flow-col items-start gap-3 md:auto-cols-[minmax(200px,1fr)]">
        {lanes.map((lane) => (
          <Lane key={lane.statusId} lane={lane} />
        ))}
      </div>
    </div>
  );
}
