import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";

// Tags in the task panel against a real taskbuddy-api (APP-4): the names the
// panel saves are the task's tags as the API then answers them, one of the
// user's own tags keeps its spelling, and the board filters by a saved tag.

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = {
  accessToken?: string;
  data?: { accessToken: string };
};
type Board = {
  id: number;
  columns: {
    statusId: number;
    code: string;
    cards: { id: number; tags: { name: string }[] }[];
  }[];
};
type Task = { tags: { name: string }[] };

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

const names = (tags: { name: string }[]) => tags.map(({ name }) => name).sort();

test("tags are set by name in the panel, read back by the API, and filter the board", async ({
  page,
  request,
  apiURL,
}) => {
  const account = newAccount("tags");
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
  const created = board.columns.find(({ code }) => code === "CREATED")!;
  const make = async (title: string) => {
    const made = await request.post(`${apiURL}/api/v2/tasks`, {
      headers,
      data: { boardId, statusId: created.statusId, title },
    });
    expect(made.status()).toBe(201);
    return ((await made.json()) as { task: { id: number } }).task.id;
  };
  const plan = await make("Plan the launch");
  const bills = await make("Pay the bills");
  // One tag of the user's own, on another task: the panel suggests it.
  await call<Task>(request, `${apiURL}/api/v2/tasks/${bills}`, {
    method: "PATCH",
    headers,
    data: { tags: ["Økonomi"] },
  });
  const read = (id: number) =>
    call<Task>(request, `${apiURL}/api/v2/tasks/${id}`, { headers });

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}?task=${plan}`);
  const form = page.locator("[data-task-form]");
  const field = page.getByRole("combobox", { name: "Find or create a tag" });
  const add = form.locator("[data-field=tags-add]");
  const saved = () =>
    form
      .getByRole("button", { name: "Save" })
      .click()
      .then(() => expect(form.getByText("Saved.")).toBeVisible());

  // The user's tag, typed in another case: it keeps its own spelling.
  await add.click();
  await field.fill("økonomi");
  await expect(page.getByRole("option")).toHaveText(["Økonomi"]);
  await page.keyboard.press("Enter");
  // A new name, made by the API on save.
  await add.click();
  await field.fill("Lansering, Q1");
  await page.getByRole("option", { name: "Create “Lansering, Q1”" }).click();
  await saved();
  expect(names((await read(plan)).tags)).toEqual(["Lansering, Q1", "Økonomi"]);
  const tagsNow = await call<{ name: string; taskCount: number }[]>(
    request,
    `${apiURL}/api/v2/tags`,
    { headers },
  );
  expect(tagsNow).toEqual([
    { name: "Lansering, Q1", taskCount: 1 },
    { name: "Økonomi", taskCount: 2 },
  ]);

  // The board filters by the saved tag, a comma in its name and all.
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await page.goto(
    `/en/boards/${boardId}?${new URLSearchParams({ tag: "Lansering, Q1" })}`,
  );
  const titles = page
    .getByRole("region", { name: "Created" })
    .getByRole("heading", { level: 3 });
  await expect(titles).toHaveText(["Plan the launch"]);
  await page.goto(
    `/en/boards/${boardId}?${new URLSearchParams({ tag: "Økonomi" })}`,
  );
  await expect(titles).toHaveText(["Plan the launch", "Pay the bills"]);

  // Every tag taken off: the task has none.
  await page
    .getByRole("button", { name: "Plan the launch", exact: true })
    .click();
  await form
    .getByRole("button", { name: "Remove the tag Lansering, Q1" })
    .click();
  await form.getByRole("button", { name: "Remove the tag Økonomi" }).click();
  await saved();
  expect((await read(plan)).tags).toEqual([]);
  expect(names((await read(bills)).tags)).toEqual(["Økonomi"]);
});
