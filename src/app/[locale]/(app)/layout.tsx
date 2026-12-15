import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";

import { SearchPalette } from "@/components/search/search-palette";
import { SignOutForm } from "@/components/session/sign-out-form";
import { AppSidebar } from "@/components/shell/app-sidebar";
import {
  ShellSidebarProvider,
  SidebarToggle,
} from "@/components/shell/sidebar-state";
import { TimeZoneReport } from "@/components/zone/time-zone-report";
import { TravelNotice } from "@/components/zone/travel-notice";
import { ZoneScript } from "@/components/zone/zone-script";

/**
 * What the signed-in pages share: the sidebar (a sheet on a phone), a bar with
 * the button that collapses it, and the page in <main>. All of it is made when
 * the app is built, except the user at the foot of the sidebar, which waits
 * behind a <Suspense> of its own. A page renders its content, not a <main>.
 */
export default async function AppLayout({
  children,
}: LayoutProps<"/[locale]">) {
  const [
    t,
    logout,
    { SearchPalette: search, Board: board, Settings: settings },
  ] = await Promise.all([
    getTranslations("Shell"),
    getTranslations("Buttons.logout"),
    getMessages(),
  ]);

  return (
    <>
      {/* First, before anything is painted: the browser's time zone, which
          decides the day the pages show (src/lib/zone/zone.ts). */}
      <ZoneScript reload />
      <TimeZoneReport />
      {/* When the user picked a zone and the browser is in another: switch or
          keep. Shown after the report has answered, never on the server. */}
      <NextIntlClientProvider
        messages={{ Settings: { travel: settings.travel } }}
      >
        <TravelNotice />
      </NextIntlClientProvider>
      <a
        href="#content"
        className="sr-only rounded-md bg-background text-sm font-medium ring-2 ring-ring focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
      >
        {t("skipToContent")}
      </a>
      <ShellSidebarProvider>
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-background px-2">
            <SidebarToggle label={t("toggleSidebar")} />
            {/* The palette is rendered in the browser too: it gets its texts,
                and the board's words for a status, a priority and a date. */}
            <NextIntlClientProvider
              messages={{
                SearchPalette: search,
                Board: {
                  status: board.status,
                  priority: board.priority,
                  due: board.due,
                },
              }}
            >
              <div className="ml-auto flex items-center">
                <SearchPalette />
              </div>
            </NextIntlClientProvider>
            {/* The menu with sign-out needs scripts. With JavaScript off this
                button is the way out; with it on, neither the browser nor React
                makes anything of what is in here, also when the scripts did not
                load. */}
            <noscript>
              <SignOutForm label={logout("title")} />
            </noscript>
          </header>
          <main
            id="content"
            // For the skip link: a target that cannot take focus only scrolls.
            tabIndex={-1}
            className="flex flex-1 flex-col outline-none"
          >
            {children}
          </main>
        </div>
      </ShellSidebarProvider>
    </>
  );
}
