import {
  type APIRequestContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test";

import { newAccount } from "../e2e/support/account";

// The checklist and Delete in the task panel against a real taskbuddy-api:
// what the panel writes is what the API then answers, and Undo puts a deleted
// task back where it was on the board.

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = {
  accessToken?: string;
  data?: { accessToken: string };
};
type Board = {
  id: number;
  columns: { statusId: number; code: string; cards: { id: number }[] }[];
};
type Checklist = {
  items: { id: number; text: string; done: boolean }[];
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

/** A new account with a board, these tasks in it, signed in in the page. */
async function setUp(
  page: Page,
  request: APIRequestContext,
  apiURL: string,
  titles: string[],
) {
  const account = newAccount("checklist");
  const session = await call<Session>(request, `${apiURL}/api/auth/sign-up`, {
    method: "POST",
    data: {
      ...account,
      username: account.email,
      displayName: `${account.firstName} ${account.lastName}`,
    },
  });
  const headers = {
    authorization: `Bearer ${session.accessToken ?? session.data?.accessToken}`,
  };
  const [{ id: boardId }] = await call<{ id: number }[]>(
    request,
    `${apiURL}/api/v2/boards`,
    { headers },
  );
  const readBoard = () =>
    call<Board>(request, `${apiURL}/api/v2/boards/${boardId}`, { headers });
  const inProgress = (await readBoard()).columns.find(
    ({ code }) => code === "IN_PROGRESS",
  )!.statusId;
  const ids: number[] = [];
  for (const title of titles) {
    const made = await request.post(`${apiURL}/api/v2/tasks`, {
      headers,
      data: { boardId, statusId: inProgress, title },
    });
    expect(made.status()).toBe(201);
    ids.push(((await made.json()) as { task: { id: number } }).task.id);
  }

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  return { headers, boardId, ids, readBoard, inProgress };
}

test("the checklist is written at once, as the panel shows it", async ({
  page,
  request,
  apiURL,
}) => {
  const { headers, boardId, ids } = await setUp(page, request, apiURL, [
    "Plan the launch",
  ]);
  const [taskId] = ids;
  const read = () =>
    call<Checklist>(request, `${apiURL}/api/v2/tasks/${taskId}/checklist`, {
      headers,
    });
  await page.goto(`/en/boards/${boardId}?task=${taskId}`);
  const panel = page.getByRole("dialog");
  const list = panel.locator("[data-checklist]");
  const settled = () => expect(list.locator("[aria-busy]")).toHaveCount(0);
  const add = panel.getByRole("textbox", { name: "New checklist item" });

  for (const text of ["Book the room", "Send the invite", "Order food"]) {
    await add.fill(text);
    await page.keyboard.press("Enter");
  }
  await settled();
  await expect
    .poll(async () => (await read()).items.map(({ text }) => text))
    .toEqual(["Book the room", "Send the invite", "Order food"]);

  await list.getByRole("checkbox", { name: "Book the room" }).check();
  await panel.getByRole("button", { name: "Rename Order food" }).click();
  await panel
    .getByRole("textbox", { name: "New text for Order food" })
    .fill("Order the food");
  await page.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Delete Send the invite" }).click();
  const handle = panel.getByRole("button", { name: "Move Book the room" });
  await handle.focus();
  await page.keyboard.press("Space");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  await page.keyboard.press("ArrowDown");
  await expect(list.locator("[aria-live]")).toContainText(
    "Book the room is now item 2 of 2",
  );
  await page.keyboard.press("Space");
  await settled();

  await expect
    .poll(async () =>
      (await read()).items.map(({ text, done }) => [text, done]),
    )
    .toEqual([
      ["Order the food", false],
      ["Book the room", true],
    ]);
  await expect(panel.getByText("Unsaved changes")).toBeHidden();
  // The card counts them, read from the API.
  await page.keyboard.press("Escape");
  await expect(
    page
      .getByRole("button", { name: "Plan the launch", exact: true })
      .getByText("1/2", { exact: true }),
  ).toBeVisible();
});

test("Delete moves the task to Deleted, and Undo puts it back in its place", async ({
  page,
  request,
  apiURL,
}) => {
  const { boardId, ids, readBoard } = await setUp(page, request, apiURL, [
    "Alpha",
    "Bravo",
    "Charlie",
  ]);
  const [, bravo] = ids;
  const column = async (code: string) =>
    (await readBoard()).columns
      .find((one) => one.code === code)!
      .cards.map(({ id }) => id);
  const before = await column("IN_PROGRESS");
  expect(before).toContain(bravo);

  await page.goto(`/en/boards/${boardId}?task=${bravo}`);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete task" })
    .click();
  const toast = page.locator("[data-trash-toast]");
  await expect(toast).toHaveText(/“Bravo” was moved to Deleted\./);
  await expect(toast.getByRole("button", { name: "Undo" })).toBeFocused();
  expect(await column("DELETED")).toContain(bravo);
  expect(await column("IN_PROGRESS")).not.toContain(bravo);

  await page.keyboard.press("Enter");
  await expect(toast).toHaveText(/“Bravo” is back in In progress\./);
  // Back in its status, at the same place.
  expect(await column("IN_PROGRESS")).toEqual(before);
});
