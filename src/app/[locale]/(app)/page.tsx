import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { BoardIcon } from "@/components/board/board-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { getMyBoards } from "@/server/boards/my-boards";
import { getCurrentUser } from "@/server/session/current-user";

// Home: the first page after signing in. It greets the user and lists their
// boards. Everything outside the boundaries is made when the app is built and
// is the same for everyone. Nothing about a user may be put there.
export default async function Home() {
  const t = await getTranslations("Home");

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-4 md:p-8">
      <div className="flex flex-col gap-1">
        {/* As high as the lines they wait for, so that nothing moves. */}
        <div className="flex min-h-9 items-center">
          <Suspense fallback={<Skeleton className="h-7 w-48" />}>
            <Greeting />
          </Suspense>
        </div>
        <div className="flex min-h-5 items-center text-sm text-muted-foreground">
          <Suspense fallback={<Skeleton className="h-3.5 w-40" />}>
            <Summary />
          </Suspense>
        </div>
      </div>
      <section aria-labelledby="boards-heading" className="flex flex-col gap-3">
        <h2 id="boards-heading" className="text-base font-semibold">
          {t("boardsHeading")}
        </h2>
        <Suspense fallback={<BoardsSkeleton />}>
          <Boards />
        </Suspense>
      </section>
    </div>
  );
}

async function Greeting() {
  const [t, { firstName }] = await Promise.all([
    getTranslations("Home"),
    getCurrentUser(),
  ]);
  const name = firstName.trim();
  return (
    <h1 className="truncate text-2xl/9 font-semibold tracking-[-0.02em] md:text-[28px]">
      {name ? t("greeting", { firstName: name }) : t("greetingNoName")}
    </h1>
  );
}

async function Summary() {
  const [t, boards] = await Promise.all([
    getTranslations("Home"),
    getMyBoards(),
  ]);
  const tasks = boards.reduce((sum, board) => sum + board.visibleTaskCount, 0);
  return <p>{t("summary", { boards: boards.length, tasks })}</p>;
}

async function Boards() {
  const [t, boards] = await Promise.all([
    getTranslations("Home"),
    getMyBoards(),
  ]);

  if (boards.length === 0) {
    return (
      <div className="flex flex-col items-start gap-1 rounded-xl border border-dashed p-6">
        <p className="text-sm font-medium">{t("emptyTitle")}</p>
        <p className="max-w-md text-sm text-pretty text-muted-foreground">
          {t("emptyText")}
        </p>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {boards.map((board) => (
        <li key={board.id}>
          <Link
            href={`/boards/${board.id}`}
            className="flex h-full flex-col gap-3 rounded-xl border border-card-border bg-card p-4 shadow-card transition-[border-color,box-shadow,translate] duration-200 ease-snappy outline-none hover:-translate-y-px hover:border-card-hover-border hover:shadow-raised focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <span className="flex items-center gap-2.5">
              <BoardIcon />
              <span className="truncate text-sm font-semibold">
                {board.name}
              </span>
              {board.isDefault && (
                <span className="ml-auto rounded-full bg-muted px-2 text-xs/5 font-medium text-muted-foreground">
                  {t("default")}
                </span>
              )}
            </span>
            <span className="text-[13px] text-muted-foreground">
              {t("taskCount", { count: board.visibleTaskCount })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function BoardsSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="h-[88px] rounded-xl" />
      ))}
    </div>
  );
}
