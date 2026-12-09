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

type Session = {
  accessToken?: string;
  data?: { accessToken: string };
};

type Summary = { id: number; taskCount: number; visibleTaskCount: number };

const lane = (page: Page, name: string) => page.getByRole("region", { name });
const pages = (page: Page) => page.getByRole("navigation", { name: "Pages" });

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

test("Home, the sidebar and the board count only the cards on show, and follow a new one", async ({
  page,
  request,
  apiURL,
}) => {
  // A made-up account on the API on this machine (see the config).
  const account = newAccount("count");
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
  const summaries = () =>
    call<Summary[]>(request, `${apiURL}/api/v2/boards`, { headers });

  // The Default board is there with the sign-up's answer (API 31bed6c).
  const [{ id: boardId }] = await summaries();
  const board = await call<{
    columns: { statusId: number; code: string }[];
  }>(request, `${apiURL}/api/v2/boards/${boardId}`, { headers });
  const statusOf = (code: string) =>
    board.columns.find((column) => column.code === code)!.statusId;

  // Two cards on show, one cancelled and one deleted.
  for (const [code, title] of [
    ["CREATED", "Write the press release"],
    ["IN_PROGRESS", "Buy the domain"],
    ["CANCELLED", "Print flyers"],
    ["DELETED", "Hire a mascot"],
  ]) {
    const made = await request.post(`${apiURL}/api/v2/tasks`, {
      headers,
      data: { boardId, statusId: statusOf(code), title },
    });
    expect(made.status(), `a ${code} card`).toBe(201);
  }
  expect(await summaries()).toEqual([
    expect.objectContaining({ id: boardId, taskCount: 4, visibleTaskCount: 2 }),
  ]);

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");

  const sidebarBoards = pages(page)
    .getByRole("list", { name: "Boards" })
    .getByRole("link");
  await expect(page.getByText("1 board and 2 tasks.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Your boards" }).getByRole("link"),
  ).toHaveText([/^Default\s*Default2 tasks$/]);
  await expect(sidebarBoards).toHaveText([/^Default\s*2$/]);

  await sidebarBoards.click();
  await expect(page).toHaveURL(`/en/boards/${boardId}`);
  await expect(
    page.getByText("2 tasks", { exact: true }).filter({ visible: true }),
  ).toBeVisible();

  const created = lane(page, "Created");
  await created.getByRole("button", { name: "Add task to Created" }).click();
  await created.getByRole("textbox").fill("Book the photographer");
  await created.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByText("3 tasks", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(sidebarBoards).toHaveText([/^Default\s*3$/]);

  await pages(page).getByRole("link", { name: "Home" }).click();
  await expect(page.getByText("1 board and 3 tasks.")).toBeVisible();
  expect(await summaries()).toEqual([
    expect.objectContaining({ taskCount: 5, visibleTaskCount: 3 }),
  ]);
});
