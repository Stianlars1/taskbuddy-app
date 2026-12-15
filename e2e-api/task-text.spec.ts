import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";

// The task's text against a real taskbuddy-api: a task the old app wrote (a
// plain description, Quill 2 HTML with a picture) is edited in the panel, and
// the API then holds one text, without the picture or Quill's markup.

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = { accessToken?: string; data?: { accessToken: string } };
type Board = { id: number; columns: { statusId: number; code: string }[] };
type Task = { description: string | null; content: string | null };

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

test("an old task's text is folded, cleaned and emptied as the API reads it", async ({
  page,
  request,
  apiURL,
}) => {
  const account = newAccount("text");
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
  const made = await request.post(`${apiURL}/api/v2/tasks`, {
    headers,
    data: {
      boardId,
      statusId: board.columns.find(({ code }) => code === "CREATED")!.statusId,
      title: "Old task",
    },
  });
  expect(made.status()).toBe(201);
  const { task } = (await made.json()) as { task: { id: number } };
  const read = () =>
    call<Task>(request, `${apiURL}/api/v2/tasks/${task.id}`, { headers });

  // As the old app saved it, through v1: a plain description, and Quill's HTML
  // with a bullet list and a picture in it.
  const ui = '<span class="ql-ui" contenteditable="false"></span>';
  const old = await request.put(`${apiURL}/api/todos/${task.id}`, {
    headers,
    multipart: {
      todo: JSON.stringify({
        title: "Old task",
        description: "Plain line",
        content: `<ol><li data-list="bullet">${ui}Punkt</li></ol><p>Før<img src="data:image/png;base64,iVBORw0KGgo=">etter</p>`,
      }),
    },
  });
  expect(old.ok(), "PUT /api/todos").toBe(true);
  expect(await read()).toMatchObject({ description: "Plain line" });

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}?task=${task.id}`);
  const form = page.locator("[data-task-form]");
  const editor = form.getByRole("textbox", { name: "Description" });
  const saved = () =>
    form
      .getByRole("button", { name: "Save" })
      .click()
      .then(() => expect(form.getByText("Saved.")).toBeVisible());

  await form.getByRole("button", { name: "Edit description" }).click();
  await expect(editor).toBeFocused();
  await page.keyboard.type(" ok");
  await saved();
  // One text: the plain line in front, a real bullet list, no picture.
  expect(await read()).toEqual(
    expect.objectContaining({
      description: null,
      content:
        "<p>Plain line</p><ul><li><p>Punkt</p></li></ul><p>Føretter ok</p>",
    }),
  );

  // Emptied: no text at all.
  await form.getByRole("button", { name: "Edit description" }).click();
  await expect(editor).toBeFocused();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+a" : "Control+a",
  );
  await page.keyboard.press("Backspace");
  await saved();
  expect(await read()).toMatchObject({ description: null, content: null });
  await expect(form.locator("[data-task-text]")).toHaveText("No description.");
});
