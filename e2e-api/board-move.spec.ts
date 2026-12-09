import {
  type APIRequestContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test";

import { newAccount } from "../e2e/support/account";

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Board = {
  id: number;
  version: number;
  columns: { statusId: number; code: string; cards: { title: string }[] }[];
};

const lane = (page: Page, name: string) => page.getByRole("region", { name });
const titles = (page: Page, name: string) =>
  lane(page, name).getByRole("heading", { level: 3 });

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

test("a card dragged with the mouse is in the same place after a reload", async ({
  page,
  request,
  apiURL,
}) => {
  // A made-up account on the API on this machine (see the config).
  const account = newAccount("move");
  const session = await call<{
    accessToken?: string;
    data?: { accessToken: string };
  }>(request, `${apiURL}/api/auth/sign-up`, {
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
  const statusOf = async (code: string) => {
    const board = await call<Board>(
      request,
      `${apiURL}/api/v2/boards/${boardId}`,
      { headers },
    );
    return board.columns.find((column) => column.code === code)!.statusId;
  };
  const created = await statusOf("CREATED");
  const inProgress = await statusOf("IN_PROGRESS");
  // Through v1, the only way the API has to make a task.
  for (const [title, statusId] of [
    ["Alpha", created],
    ["Bravo", created],
    ["Charlie", inProgress],
    ["Delta", inProgress],
  ] as const) {
    await call(request, `${apiURL}/api/todos`, {
      method: "POST",
      headers,
      multipart: {
        todo: JSON.stringify({
          title,
          description: null,
          statusId,
          priority: "MEDIUM",
          dueDate: null,
          files: null,
          content: null,
          tags: [],
          timezone: "Europe/Oslo",
          dashboardIds: [boardId],
        }),
      },
    });
  }

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}`);
  await expect(titles(page, "In progress")).toHaveText(["Charlie", "Delta"]);

  // Alpha, from Created, onto the lower half of Charlie: between the two.
  const from = (await page
    .getByRole("button", { name: "Alpha", exact: true })
    .boundingBox())!;
  const onto = (await page
    .getByRole("button", { name: "Charlie", exact: true })
    .boundingBox())!;
  await page.mouse.move(from.x + 24, from.y + 16);
  await page.mouse.down();
  await page.mouse.move(from.x + 34, from.y + 26, { steps: 4 });
  await page.mouse.move(onto.x + 24, onto.y + onto.height * 0.8, {
    steps: 16,
  });
  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.request().headers()["next-action"] !== undefined,
  );
  await page.mouse.up();
  expect((await moved).ok()).toBe(true);
  await expect(titles(page, "In progress")).toHaveText([
    "Charlie",
    "Alpha",
    "Delta",
  ]);

  await page.reload();
  await expect(titles(page, "In progress")).toHaveText([
    "Charlie",
    "Alpha",
    "Delta",
  ]);
  await expect(titles(page, "Created")).toHaveText(["Bravo"]);

  // And the API has it so, with its version moved on.
  const board = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    {
      headers,
    },
  );
  expect(
    board.columns
      .find(({ code }) => code === "IN_PROGRESS")!
      .cards.map(({ title }) => title),
  ).toEqual(["Charlie", "Alpha", "Delta"]);
  expect(board.version).toBeGreaterThan(0);
});
