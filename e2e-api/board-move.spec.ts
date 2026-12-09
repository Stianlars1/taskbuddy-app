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
  // The API makes the Default board after it has answered the sign-up, in a
  // task of its own (AuthenticationService): wait for it to be there.
  let boards: { id: number }[] = [];
  await expect
    .poll(async () => {
      boards = await call<{ id: number }[]>(
        request,
        `${apiURL}/api/v2/boards`,
        { headers },
      );
      return boards.length;
    })
    .toBe(1);
  const [{ id: boardId }] = boards;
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
  const { version: before } = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    { headers },
  );
  // The API orders cards it has not had moved by v1's order: read it.
  await expect(titles(page, "In progress")).toHaveCount(2);
  await expect(titles(page, "Created")).toHaveCount(2);
  const [first, second] = await titles(page, "In progress").allTextContents();
  const [held, stays] = await titles(page, "Created").allTextContents();
  const after = [first, held, second];

  // The first card of Created onto the lower half of the first card of In
  // progress: between the two.
  const from = (await page
    .getByRole("button", { name: held, exact: true })
    .boundingBox())!;
  const onto = (await page
    .getByRole("button", { name: first, exact: true })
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
  await moved;
  await expect(titles(page, "In progress")).toHaveText(after);

  await page.reload();
  await expect(titles(page, "In progress")).toHaveText(after);
  await expect(titles(page, "Created")).toHaveText([stays]);

  // And the API has it so.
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
  ).toEqual(after);
  // One move: the version went on by one.
  expect(board.version).toBe(before + 1);
});
