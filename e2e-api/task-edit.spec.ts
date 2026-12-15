import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";

// Editing in the task panel against a real taskbuddy-api: what the panel
// saves is what the API then answers, in three browser time zones.

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = {
  accessToken?: string;
  data?: { accessToken: string };
};
type Board = { id: number; columns: { statusId: number; code: string }[] };
type Task = {
  title: string;
  dueDate: string | null;
  priority: string | null;
  statusId: number;
};

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

/** The user's today, as the panel's picker has it: the browser's zone's. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(Date.now());
}

for (const timezoneId of ["Europe/Oslo", "America/New_York", "UTC"]) {
  test.describe(`With the browser in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("a due date is set, removed and left alone as the API reads it", async ({
      page,
      request,
      apiURL,
    }) => {
      const account = newAccount("edit");
      const session = await call<Session>(
        request,
        `${apiURL}/api/auth/sign-up`,
        {
          method: "POST",
          data: {
            ...account,
            username: account.email,
            displayName: `${account.firstName} ${account.lastName}`,
          },
        },
      );
      const headers = {
        authorization: `Bearer ${session.accessToken ?? session.data?.accessToken}`,
      };
      const [{ id: boardId }] = await call<{ id: number }[]>(
        request,
        `${apiURL}/api/v2/boards`,
        { headers },
      );
      const board = await call<Board>(
        request,
        `${apiURL}/api/v2/boards/${boardId}`,
        { headers },
      );
      const statusOf = (code: string) =>
        board.columns.find((column) => column.code === code)!.statusId;
      const made = await request.post(`${apiURL}/api/v2/tasks`, {
        headers,
        data: { boardId, statusId: statusOf("CREATED"), title: "Plan" },
      });
      expect(made.status()).toBe(201);
      const { task } = (await made.json()) as { task: { id: number } };
      const read = () =>
        call<Task>(request, `${apiURL}/api/v2/tasks/${task.id}`, { headers });

      await page.goto("/en/sign-in");
      await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
      await page
        .getByRole("textbox", { name: "Password" })
        .fill(account.password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL("/en");
      await page.goto(`/en/boards/${boardId}?task=${task.id}`);
      const form = page.locator("[data-task-form]");
      const saved = () =>
        form
          .getByRole("button", { name: "Save" })
          .click()
          .then(() => expect(form.getByText("Saved.")).toBeVisible());

      // Set: the 15th of the board's month, with a priority and a status.
      const day = `${todayIn(timezoneId).slice(0, 8)}15`;
      await form.getByRole("button", { name: "Add due date" }).click();
      // The 15th of a month: "…, December 15th, 2026".
      const month = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        month: "long",
      }).format(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1));
      await page
        .getByRole("button", {
          name: new RegExp(`\\b${month} 15th, ${day.slice(0, 4)}\\b`),
        })
        .click();
      // A task made through v2 has a Medium priority.
      await form.getByRole("button", { name: "Priority: Medium" }).click();
      await page.getByRole("menuitemradio", { name: "High" }).click();
      await form.getByRole("button", { name: "Status: Created" }).click();
      await page.getByRole("menuitemradio", { name: "In progress" }).click();
      await saved();
      expect(await read()).toMatchObject({
        dueDate: day,
        priority: "HIGH",
        statusId: statusOf("IN_PROGRESS"),
      });

      // Removed.
      await form.getByRole("button", { name: "Remove due date" }).click();
      await saved();
      expect((await read()).dueDate).toBeNull();

      // A save that does not touch the date leaves the task without one.
      await form.getByRole("textbox", { name: "Title" }).fill("Plan again");
      await saved();
      expect(await read()).toMatchObject({
        title: "Plan again",
        dueDate: null,
        priority: "HIGH",
      });
    });
  });
}
