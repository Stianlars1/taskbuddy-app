import { getTranslations } from "next-intl/server";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { initials } from "@/lib/initials";
import { isApiError } from "@/server/api/errors";
import { getMyBoards } from "@/server/boards/my-boards";
import { getCurrentMe } from "@/server/session/current-user";

import {
  BoardLinks,
  type NavBoard,
  NavMenu,
  NavMenuFallback,
  type NavTexts,
  SidebarBrand,
} from "./nav-menu";
import { SidebarStateScript } from "./sidebar-state";
import { type Identity, UserMenu, type UserMenuTexts } from "./user-menu";

/**
 * The sidebar of the signed-in pages: the logo, the pages, the boards and the
 * user. All of it but the boards and the user is made when the app is built,
 * and is the same for everyone.
 */
export async function AppSidebar() {
  const [shell, language, theme, logout] = await Promise.all([
    getTranslations("Shell"),
    getTranslations("Language"),
    getTranslations("Theme"),
    getTranslations("Buttons.logout"),
  ]);
  const navTexts: NavTexts = { home: shell("home") };
  const userTexts: UserMenuTexts = {
    account: shell("account"),
    language: language("trigger"),
    settings: shell("settings"),
    signOut: logout("title"),
    theme: {
      trigger: theme("trigger"),
      light: theme("light"),
      dark: theme("dark"),
      system: theme("system"),
    },
  };

  return (
    <Sidebar
      collapsible="icon"
      mobileTitle={shell("sidebarTitle")}
      mobileDescription={shell("sidebarDescription")}
    >
      <SidebarStateScript />
      <SidebarHeader>
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={shell("navigation")}>
          <Suspense fallback={<NavMenuFallback texts={navTexts} />}>
            <NavMenu texts={navTexts} />
          </Suspense>
          <SidebarGroup>
            {/* Collapsed, the label is hidden over the link above it: it must not
                take that link's pointer. */}
            <SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">
              {shell("boards")}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <Suspense fallback={<BoardsSkeleton />}>
                <SidebarBoards
                  empty={shell("noBoards")}
                  label={shell("boards")}
                />
              </Suspense>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <Suspense fallback={<UserSkeleton />}>
          <SidebarUser texts={userTexts} />
        </Suspense>
      </SidebarFooter>
    </Sidebar>
  );
}

/** Two lines where the boards come. */
function BoardsSkeleton() {
  return (
    <div className="flex flex-col gap-1">
      {[0, 1].map((line) => (
        <div key={line} className="flex h-8 items-center gap-2 px-2">
          <Skeleton className="size-4 shrink-0 rounded-sm" />
          <Skeleton className="h-3.5 w-28 group-data-[collapsible=icon]:hidden" />
        </div>
      ))}
    </div>
  );
}

/**
 * The user's boards. When the API is away the list is left out, as the user is
 * in `SidebarUser`, so that the shell stays and the page says what is wrong.
 */
export async function SidebarBoards({
  empty,
  label,
}: {
  empty: string;
  /**
   * Names the list. Not by the label's id: the sidebar is rendered twice (the
   * sheet and the desktop sidebar), and an id would be too.
   */
  label: string;
}) {
  let boards: NavBoard[];
  try {
    boards = (await getMyBoards()).map(({ id, name, visibleTaskCount }) => ({
      id,
      name,
      visibleTaskCount,
    }));
  } catch (error) {
    unstable_rethrow(error);
    if (!isApiError(error)) throw error;
    console.error(`The sidebar is shown without the boards. ${error.message}`);
    return null;
  }
  return <BoardLinks boards={boards} empty={empty} label={label} />;
}

/** As large as the button it waits for, collapsed or not: nothing moves. */
function UserSkeleton() {
  return (
    <div className="flex h-12 items-center gap-2 p-2 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:p-0">
      <Skeleton className="size-8 shrink-0 rounded-full" />
      <div className="grid flex-1 gap-1.5 group-data-[collapsible=icon]:hidden">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3 w-36" />
      </div>
    </div>
  );
}

/**
 * Reads the session, so it sits inside a <Suspense>. The picture is the API's
 * signed link (`/api/v2/me`), valid for 7 days; initials stand in for it when
 * there is none or it does not load. Settings › Profil refreshes the page
 * after a change, which reads it again.
 *
 * When the API is away the menu is shown without the user, so that the shell
 * stays and the page can say what is wrong (error.tsx). A user the API does
 * not know is sent to sign-in by `getCurrentUser`, here as everywhere.
 */
export async function SidebarUser({ texts }: { texts: UserMenuTexts }) {
  let user: Identity | null = null;
  try {
    const { firstName, lastName, email, pictureUrl } = await getCurrentMe();
    user = {
      name: `${firstName} ${lastName}`.trim() || email,
      email,
      initials: initials({ firstName, lastName, email }),
      picture: pictureUrl,
    };
  } catch (error) {
    unstable_rethrow(error);
    if (!isApiError(error)) throw error;
    // The page may ask for no user itself, like the 404: then only this line says
    // that something is wrong. The message names the kind and the status. The
    // error is left out, since its cause names the API's address.
    console.error(`The sidebar is shown without the user. ${error.message}`);
  }
  return <UserMenu user={user} texts={texts} />;
}
