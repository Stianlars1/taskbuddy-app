"use client";

import { ListFilter, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { cn } from "cn";
import { useCallback, useMemo } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type TagTone, tagTone } from "@/lib/board/columns";
import {
  type BoardFilter,
  type DueFilter,
  dueFilters,
  filterOf,
  filterOptions,
  isFiltering,
  noFilter,
  searchWithFilter,
} from "@/lib/board/filter";
import { type Priority, priorities } from "@/lib/board/schema";
import type { LaneView } from "@/lib/board/view";

import { tagColour, tagDot } from "./board-card";

/**
 * The board's filter, as the address holds it, and the way to change it. A
 * change is a new entry in the history (Back takes it back) and does not ask
 * the server for anything: the cards are filtered in the browser.
 */
export function useBoardFilter(): [BoardFilter, (next: BoardFilter) => void] {
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const filter = useMemo(() => filterOf(new URLSearchParams(query)), [query]);
  const setFilter = useCallback((next: BoardFilter) => {
    const { pathname, search, hash } = window.location;
    const query = searchWithFilter(search, next);
    if (`?${query}` === search || (query === "" && search === "")) return;
    window.history.pushState(
      null,
      "",
      `${pathname}${query ? `?${query}` : ""}${hash}`,
    );
  }, []);
  return [filter, setFilter];
}

const priorityOrder: (Priority | "none")[] = [
  ...[...priorities].reverse(),
  "none",
];

/** `values` with `value` in it, or out of it when it was in. */
function toggled<T>(values: readonly T[], value: T): T[] {
  return values.includes(value)
    ? values.filter((one) => one !== value)
    : [...values, value];
}

// The menu stays open while values are ticked.
const keepOpen = (event: Event) => event.preventDefault();

/**
 * Above the lanes: the Filter menu, the filters that are on (each can be taken
 * off), Clear, and how many of the board's cards are shown.
 */
export function BoardFilterBar({
  lanes,
  filter,
  onChange,
  shown,
  total,
}: {
  /** Every card, not only those shown: the options come from them. */
  lanes: readonly LaneView[];
  filter: BoardFilter;
  onChange: (next: BoardFilter) => void;
  shown: number;
  total: number;
}) {
  const t = useTranslations("Board");
  const options = useMemo(() => filterOptions(lanes, filter), [lanes, filter]);
  // A tag's colour as its cards have it: the one the user chose, else the
  // name's. A name only the address holds takes the name's.
  const tones = useMemo(() => {
    const byName = new Map<string, TagTone>();
    for (const { cards } of lanes) {
      for (const card of cards) {
        for (const { name, tone } of card.tags) byName.set(name, tone);
      }
    }
    return byName;
  }, [lanes]);
  const toneOf = (name: string) => tones.get(name) ?? tagTone(name);
  const on =
    filter.tags.length +
    filter.priorities.length +
    filter.due.length +
    filter.assignees.length;
  const filtering = isFiltering(filter);

  const priorityName = (one: Priority | "none") =>
    one === "none" ? t("filter.noPriority") : t(`priority.${one}`);
  const dueName = (one: DueFilter) =>
    t(`filter.${one === "none" ? "noDue" : one}`);
  const assigneeName = (one: number | "none") =>
    one === "none"
      ? t("filter.unassigned")
      : options.assignees.find(({ id }) => id === one)?.name ||
        t("filter.unnamed");

  // The filters that are on, as chips, in the menu's order.
  const chips: { key: string; name: string; tag?: string; off: BoardFilter }[] =
    [
      ...filter.priorities.map((one) => ({
        key: `priority:${one}`,
        name: `${t("filter.priority")}: ${priorityName(one)}`,
        off: { ...filter, priorities: toggled(filter.priorities, one) },
      })),
      ...filter.due.map((one) => ({
        key: `due:${one}`,
        name: dueName(one),
        off: { ...filter, due: toggled(filter.due, one) },
      })),
      ...filter.assignees.map((one) => ({
        key: `assignee:${one}`,
        name: `${t("filter.assignee")}: ${assigneeName(one)}`,
        off: { ...filter, assignees: toggled(filter.assignees, one) },
      })),
      ...filter.tags.map((one) => ({
        key: `tag:${one}`,
        name: one,
        tag: one,
        off: { ...filter, tags: toggled(filter.tags, one) },
      })),
    ];

  return (
    <div
      role="group"
      aria-label={t("filter.region")}
      className="flex flex-wrap items-center gap-1.5 px-4 pb-3 md:px-8"
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            data-filter-open=""
            aria-label={
              on > 0 ? t("filter.openCount", { count: on }) : undefined
            }
            className="max-md:h-10"
          >
            <ListFilter aria-hidden="true" />
            {t("filter.open")}
            {on > 0 && (
              <span
                aria-hidden="true"
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums"
              >
                {on}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="max-h-[min(var(--radix-dropdown-menu-content-available-height),32rem)] w-64 overflow-y-auto"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("filter.priority")}</DropdownMenuLabel>
            {priorityOrder.map((one) => (
              <DropdownMenuCheckboxItem
                key={one}
                checked={filter.priorities.includes(one)}
                onSelect={keepOpen}
                onCheckedChange={() =>
                  onChange({
                    ...filter,
                    priorities: toggled(filter.priorities, one),
                  })
                }
              >
                {priorityName(one)}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("filter.due")}</DropdownMenuLabel>
            {dueFilters.map((one) => (
              <DropdownMenuCheckboxItem
                key={one}
                checked={filter.due.includes(one)}
                onSelect={keepOpen}
                onCheckedChange={() =>
                  onChange({ ...filter, due: toggled(filter.due, one) })
                }
              >
                {dueName(one)}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("filter.assignee")}</DropdownMenuLabel>
            {[...options.assignees.map(({ id }) => id), "none" as const].map(
              (one) => (
                <DropdownMenuCheckboxItem
                  key={one}
                  checked={filter.assignees.includes(one)}
                  onSelect={keepOpen}
                  onCheckedChange={() =>
                    onChange({
                      ...filter,
                      assignees: toggled(filter.assignees, one),
                    })
                  }
                >
                  {assigneeName(one)}
                </DropdownMenuCheckboxItem>
              ),
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("filter.tags")}</DropdownMenuLabel>
            {options.tags.length === 0 ? (
              <p className="px-2 py-1.5 text-[13px] text-muted-foreground">
                {t("filter.noTags")}
              </p>
            ) : (
              options.tags.map((one) => (
                <DropdownMenuCheckboxItem
                  key={one}
                  checked={filter.tags.includes(one)}
                  onSelect={keepOpen}
                  onCheckedChange={() =>
                    onChange({ ...filter, tags: toggled(filter.tags, one) })
                  }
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
                </DropdownMenuCheckboxItem>
              ))
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {chips.length > 0 && (
        <ul className="contents">
          {chips.map(({ key, name, tag, off }) => (
            <li
              key={key}
              data-filter-chip={key}
              className={cn(
                "inline-flex h-7 max-w-full min-w-0 items-center gap-0.5 rounded-full border pr-0.5 pl-2.5 text-xs font-medium max-md:h-9",
                tag
                  ? cn("border-transparent", tagColour[toneOf(tag)])
                  : "border-border-strong bg-card",
              )}
            >
              <span className="truncate">{name}</span>
              <button
                type="button"
                aria-label={t("filter.remove", { name })}
                title={t("filter.remove", { name })}
                onClick={() => onChange(off)}
                className="inline-flex size-6 flex-none items-center justify-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:size-8 dark:hover:bg-white/15"
              >
                <XIcon aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {filtering && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange(noFilter)}
          className="text-muted-foreground max-md:h-10"
        >
          {t("filter.clear")}
        </Button>
      )}
      <p
        role="status"
        data-filter-count=""
        className="ml-auto text-[13px] text-muted-foreground empty:hidden max-md:basis-full"
      >
        {filtering && t("filter.shown", { shown, total })}
      </p>
    </div>
  );
}
