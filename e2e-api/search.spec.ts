import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = {
  accessToken?: string;
  data?: { accessToken: string };
};
type Board = {
  id: number;
  version: number;
  columns: { statusId: number; code: string }[];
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

test("the palette finds tasks through the API's search and opens one", async ({
  page,
  request,
  apiURL,
}) => {
  const account = newAccount("search");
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
  const board = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    { headers },
  );
  const statusOf = (code: string) =>
    board.columns.find((column) => column.code === code)!.statusId;

  async function make(title: string): Promise<number> {
    const made = await request.post(`${apiURL}/api/v2/tasks`, {
      headers,
      data: { boardId, statusId: statusOf("PENDING"), title },
    });
    expect(made.status()).toBe(201);
    return ((await made.json()) as { task: { id: number } }).task.id;
  }

  const byTitle = await make("Kvasir forside");
  const byText = await make("Lyd og bilde");
  const deleted = await make("Kvasir utkast");
  // The rich text as the old app writes it: the word inside markup.
  const updated = await request.put(`${apiURL}/api/todos/${byText}`, {
    headers,
    multipart: {
      todo: JSON.stringify({
        content: "<p>Spør <strong>Kvasir</strong> om lyden.</p>",
        tags: ["Video"],
      }),
    },
  });
  expect(updated.ok(), "PUT /api/todos/{id}").toBe(true);
  // To Deleted, through the board: never found.
  const current = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    { headers },
  );
  await call(
    request,
    `${apiURL}/api/v2/boards/${boardId}/cards/${deleted}/position`,
    {
      method: "PUT",
      headers,
      data: {
        statusId: statusOf("DELETED"),
        index: 0,
        version: current.version,
      },
    },
  );

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");

  // The shortcut's keys are shown by the browser alone: the key works by then.
  await expect(
    page.getByRole("banner").locator("[data-slot=kbd]").first(),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Search" });
  await palette.getByRole("combobox", { name: "Search tasks" }).fill("kvasir");
  const options = palette.getByRole("option");
  // The title hit first; the one found in its rich text after; not the deleted.
  await expect(options.nth(0)).toContainText("Kvasir forside");
  await expect(options.nth(1)).toContainText("Lyd og bilde");
  await expect(palette.getByRole("status")).toHaveText("2 results");
  await expect(options.nth(1)).toContainText("Video");

  // Markup is not text: "strong" finds nothing.
  await palette.getByRole("combobox", { name: "Search tasks" }).fill("strong");
  await expect(palette.getByRole("status")).toHaveText(
    "No results for “strong”.",
  );

  await palette.getByRole("combobox", { name: "Search tasks" }).fill("kvasir");
  await expect(options.nth(0)).toContainText("Kvasir forside");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/en/boards/${boardId}?task=${byTitle}`);
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Kvasir forside");
});
