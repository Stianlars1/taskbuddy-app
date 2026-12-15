import { CalendarClock, CircleAlert } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { BoardIcon } from "@/components/board/board-icon";
import { BoardLanes } from "@/components/board/board-lanes";
import { TaskPanel, TaskPanelLoading } from "@/components/task/task-panel";
import { TaskPanelContents } from "@/components/task/task-panel-contents";
import { TaskTrash } from "@/components/task/task-trash";
import { Skeleton } from "@/components/ui/skeleton";
import { ZoneShown } from "@/components/zone/shown-zone";
import { boardFacts } from "@/lib/board/columns";
import { boardToday } from "@/lib/board/time-zone";
import { laneViews } from "@/lib/board/view";
import { taskInAddress, taskParam } from "@/lib/task/url";
import { getMyBoard } from "@/server/boards/my-boards";
import { getMyTask } from "@/server/tasks/my-tasks";
import { currentTimeZone } from "@/server/zone/user-zone";

// The id is only known on request: everything that reads it waits behind the
// <Suspense>, and the shell around it is made at build time. `?task=` names the
// task the panel shows.
export default function BoardPage({
  params,
  searchParams,
}: PageProps<"/[locale]/boards/[boardId]">) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <Suspense fallback={<BoardSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ boardId }, query]) => (
          <Board boardId={boardId} task={taskInAddress(query[taskParam])} />
        ))}
      </Suspense>
    </div>
  );
}

async function Board({
  boardId,
  task,
}: {
  boardId: string;
  task: string | null;
}) {
  // The panel's task is read beside the board, not after it (the read is
  // cached: the panel's contents await this one). A failure is the panel's.
  if (task !== null) getMyTask(task).catch(() => {});
  const board = await getMyBoard(boardId);
  const [t, tPanel, locale, messages] = await Promise.all([
    getTranslations("Board"),
    getTranslations("TaskPanel"),
    getLocale(),
    getMessages(),
  ]);
  // After the board is read: a day depends on the request (the user's zone),
  // not on the build.
  const zone = await currentTimeZone();
  const today = boardToday(zone);
  const facts = boardFacts(board, today);

  return (
    <>
      {/* The zone this day was counted in: the browser's report renders the
          page again when the user's is another. */}
      <ZoneShown zone={zone} />
      <div className="flex flex-col gap-2 px-4 pt-6 pb-4 md:px-8">
        <div className="flex items-center gap-3">
          <BoardIcon className="size-6" />
          <h1 className="min-w-0 text-2xl/9 font-semibold tracking-[-0.02em] wrap-anywhere md:text-[28px]">
            {board.name}
          </h1>
        </div>
        <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-muted-foreground">
          <span>{t("facts.tasks", { count: facts.tasks })}</span>
          {facts.overdue > 0 && (
            <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
              <CircleAlert aria-hidden="true" className="size-3.5" />
              {t("facts.overdue", { count: facts.overdue })}
            </span>
          )}
          {facts.dueThisWeek > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock aria-hidden="true" className="size-3.5" />
              {t("facts.dueThisWeek", { count: facts.dueThisWeek })}
            </span>
          )}
        </p>
      </div>
      {/* The lanes and the panel are rendered in the browser too: they get their texts. */}
      <NextIntlClientProvider
        messages={{ Board: messages.Board, TaskPanel: messages.TaskPanel }}
      >
        {/* Delete in the panel, and its Undo, which stays after the panel closes. */}
        <TaskTrash locale={locale}>
          <TaskPanel
            task={task}
            contents={
              task !== null && (
                <Suspense
                  fallback={<TaskPanelLoading label={tPanel("loading")} />}
                >
                  <TaskPanelContents
                    value={task}
                    board={board}
                    today={today}
                    locale={locale}
                  />
                </Suspense>
              )
            }
          >
            <BoardLanes
              boardId={boardId}
              version={board.version}
              lanes={laneViews(board, today, locale)}
            />
          </TaskPanel>
        </TaskTrash>
      </NextIntlClientProvider>
    </>
  );
}

/** The head and five empty lanes, as large as what they wait for. */
function BoardSkeleton() {
  return (
    <>
      <div className="flex flex-col gap-3 px-4 pt-6 pb-4 md:px-8">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="mx-2 mb-4 flex-1 rounded-[18px] bg-table p-2 md:mx-4 md:p-4">
        <div className="grid auto-cols-[minmax(16rem,1fr)] grid-flow-col gap-3 overflow-hidden md:auto-cols-[minmax(200px,1fr)]">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-56 rounded-[14px]" />
          ))}
        </div>
      </div>
    </>
  );
}
