import "server-only";

import { unstable_rethrow } from "next/navigation";

import type { Locale } from "@/i18n/routing";
import type { Board } from "@/lib/board/schema";
import type { CalendarDay } from "@/lib/date/calendar";
import { textForDisplay } from "@/lib/rich-text/display";
import { initials } from "@/lib/initials";
import { taskView } from "@/lib/task/view";
import { getCurrentUser } from "@/server/session/current-user";
import { getMyTask } from "@/server/tasks/my-tasks";

import { TaskFailed, TaskNotFound } from "./task-details";
import { type Me, TaskEditor } from "./task-editor";

/**
 * What the panel shows for `value`, the task the address names: the task, or
 * that there is no such task on this board, or that it could not be read. A
 * failure stays in the panel: the board behind it is fine.
 */
export async function TaskPanelContents({
  value,
  board,
  today,
  locale,
}: {
  value: string;
  board: Pick<Board, "id" | "name" | "columns">;
  today: CalendarDay;
  locale: string;
}) {
  let task: Awaited<ReturnType<typeof getMyTask>>;
  let me: Me;
  try {
    // The user is read for the page already (the call is cached): the one
    // person a task can be assigned to.
    const [found, user] = await Promise.all([
      getMyTask(value),
      getCurrentUser(locale as Locale),
    ]);
    task = found;
    me = {
      id: user.id,
      initials: initials(user),
      name: [user.firstName, user.lastName]
        .map((name) => name.trim())
        .filter(Boolean)
        .join(" "),
    };
  } catch (error) {
    // A redirect (to sign-in) goes on.
    unstable_rethrow(error);
    console.error("Reading a task failed.", error);
    return <TaskFailed />;
  }
  // The search (APP-6) links a task to its own board: on another, it is not here.
  if (!task || !task.boardIds.includes(board.id)) return <TaskNotFound />;

  let view: ReturnType<typeof taskView>;
  try {
    const text = task.content ? textForDisplay(task.content) : null;
    view = taskView(task, board, { today, locale, text });
  } catch (error) {
    // A text the sanitiser cannot take: the panel says so, the board stays.
    console.error("Showing a task failed.", error);
    return <TaskFailed />;
  }
  return (
    <TaskEditor
      // A new task is a new form.
      key={task.id}
      task={view}
      boardId={String(board.id)}
      me={me}
      today={today}
      locale={locale}
    />
  );
}
