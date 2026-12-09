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

type Session = {
  accessToken?: string;
  user?: { id: number };
  data?: { accessToken: string; user?: { id: number } };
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

test("a task added from the keyboard is on the board after a reload, and a card shows its checklist and assignee", async ({
  page,
  request,
  apiURL,
}) => {
  // A made-up account on the API on this machine (see the config).
  const account = newAccount("create");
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
  const userId = session.user?.id ?? session.data?.user?.id;
  expect(userId, "the sign-up answers the user").toBeDefined();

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
  const boardNow = () =>
    call<Board>(request, `${apiURL}/api/v2/boards/${boardId}`, { headers });
  const statusOf = async (code: string) =>
    (await boardNow()).columns.find((column) => column.code === code)!.statusId;

  // A card with a checklist of 1 done of 2, assigned to the user, made through
  // the API itself.
  const made = await request.post(`${apiURL}/api/v2/tasks`, {
    headers,
    data: {
      boardId,
      statusId: await statusOf("IN_PROGRESS"),
      title: "Write the press release",
      assigneeId: userId,
    },
  });
  expect(made.status()).toBe(201);
  const { task } = (await made.json()) as { task: { id: number } };
  const checklist = `${apiURL}/api/v2/tasks/${task.id}/checklist`;
  const first = await call<{ items: { id: number }[] }>(request, checklist, {
    method: "POST",
    headers,
    data: { text: "Draft" },
  });
  await call(request, checklist, {
    method: "POST",
    headers,
    data: { text: "Send" },
  });
  await call(request, `${checklist}/${first.items[0].id}`, {
    method: "PATCH",
    headers,
    data: { done: true },
  });

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}`);

  const card = page.getByRole("article", { name: "Write the press release" });
  await expect(card.getByText("1/2", { exact: true })).toBeVisible();
  await expect(card.getByText("KN", { exact: true })).toBeVisible();
  await expect(card.getByText("Assigned to Kari Nordmann")).toBeAttached();

  const { version: before } = await boardNow();
  const open = lane(page, "Created").getByRole("button", {
    name: "Add task to Created",
  });
  await open.focus();
  await page.keyboard.press("Enter");
  const field = lane(page, "Created").getByRole("textbox");
  await expect(field).toBeFocused();
  await page.keyboard.type("Book the photographer");
  const answer = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.request().headers()["next-action"] !== undefined,
  );
  await page.keyboard.press("Enter");
  await answer;
  await expect(titles(page, "Created")).toHaveText(["Book the photographer"]);
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();

  await page.reload();
  await expect(titles(page, "Created")).toHaveText(["Book the photographer"]);
  // No checklist, no assignee: neither is shown.
  const added = page.getByRole("article", { name: "Book the photographer" });
  await expect(added.getByText(/\d\/\d/)).toHaveCount(0);
  await expect(added.getByText(/Assigned/)).toHaveCount(0);

  // And the API has it so: last in its lane, the board one version on.
  const board = await boardNow();
  expect(
    board.columns
      .find(({ code }) => code === "CREATED")!
      .cards.map(({ title }) => title),
  ).toEqual(["Book the photographer"]);
  expect(board.version).toBe(before + 1);
});
