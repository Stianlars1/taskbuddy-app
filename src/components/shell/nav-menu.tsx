"use client";

import { House } from "lucide-react";

import { BoardIcon } from "@/components/board/board-icon";

import { Logo } from "@/components/brand/logo";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link, usePathname } from "@/i18n/navigation";

export type NavTexts = {
  home: string;
};

// Only what exists. A page that comes gets its line here.
const pages = [{ href: "/", text: "home", icon: House }] as const;

// The design marks the page that is showing with its own colour, not the
// hover colour shadcn/ui gives it.
const selected =
  "data-active:bg-selected data-active:font-semibold data-active:text-selected-foreground";

function Pages({
  texts,
  current,
  onNavigate,
}: {
  texts: NavTexts;
  /** The path without its locale, or null while it is not known. */
  current: string | null;
  onNavigate?: () => void;
}) {
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          {pages.map(({ href, text, icon: Icon }) => (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton
                asChild
                isActive={current === href}
                tooltip={texts[text]}
                className={selected}
              >
                <Link
                  href={href}
                  aria-current={current === href ? "page" : undefined}
                  onClick={onNavigate}
                >
                  <Icon aria-hidden="true" />
                  <span>{texts[text]}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * The pages, with the one that is showing marked. It reads the address, which
 * is not known when a page with a free path (the 404) is made at build time:
 * render it inside a <Suspense> with `NavMenuFallback`.
 */
export function NavMenu({ texts }: { texts: NavTexts }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  return (
    <Pages
      texts={texts}
      current={pathname}
      onNavigate={() => setOpenMobile(false)}
    />
  );
}

/** The same list with no page marked: nothing moves when the real one comes. */
export function NavMenuFallback({ texts }: { texts: NavTexts }) {
  return <Pages texts={texts} current={null} />;
}

export type NavBoard = {
  id: number;
  name: string;
  /** The cards in the board's lanes (not the bin's), as on Home. */
  visibleTaskCount: number;
};

function BoardList({
  boards,
  current,
  empty,
  label,
  onNavigate,
}: {
  boards: NavBoard[];
  current: string | null;
  empty: string;
  label: string;
  onNavigate?: () => void;
}) {
  if (boards.length === 0) {
    return (
      <p className="px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
        {empty}
      </p>
    );
  }
  return (
    <SidebarMenu aria-label={label}>
      {boards.map(({ id, name, visibleTaskCount }) => {
        const href = `/boards/${id}`;
        const isCurrent = current === href;
        return (
          <SidebarMenuItem key={id}>
            <SidebarMenuButton
              asChild
              isActive={isCurrent}
              tooltip={name}
              className={selected}
            >
              <Link
                href={href}
                aria-current={isCurrent ? "page" : undefined}
                onClick={onNavigate}
              >
                <BoardIcon className="size-4 gap-px p-[3px]" />
                <span className="truncate">{name}</span>
                {/* On Home, the same count is in words. */}
                <span
                  aria-hidden="true"
                  className="ml-auto text-xs font-medium text-muted-foreground tabular-nums group-data-[collapsible=icon]:hidden"
                >
                  {visibleTaskCount}
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

/** The user's boards, with the one that is showing marked. */
export function BoardLinks({
  boards,
  empty,
  label,
}: {
  boards: NavBoard[];
  empty: string;
  label: string;
}) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  return (
    <BoardList
      boards={boards}
      current={pathname}
      empty={empty}
      label={label}
      onNavigate={() => setOpenMobile(false)}
    />
  );
}

/**
 * The logo and the wordmark, as a way to the first page. As high as the bar
 * beside it with the header's padding, collapsed or not, so that nothing under
 * it moves; collapsed, the sidebar is as wide as the logo and cuts the word off.
 */
export function SidebarBrand() {
  const { setOpenMobile } = useSidebar();
  return (
    <Link
      href="/"
      onClick={() => setOpenMobile(false)}
      className="flex h-8 items-center gap-2.5 overflow-hidden rounded-md px-0.5 font-wordmark text-[1.0625rem] font-semibold tracking-[-0.01em] ring-sidebar-ring outline-hidden focus-visible:ring-2"
    >
      <Logo className="size-7 shrink-0" />
      <span>TaskBuddy</span>
    </Link>
  );
}
