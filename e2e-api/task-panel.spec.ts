import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = {
  accessToken?: string;
  user?: { id: number };
  data?: { accessToken: string; user?: { id: number } };
};
type Board = { id: number; columns: { statusId: number; code: string }[] };

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

const ui = '<span class="ql-ui" contenteditable="false"></span>';

test("a task made through the API opens in the panel with what it holds", async ({
  page,
  request,
  apiURL,
}) => {
  const account = newAccount("panel");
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
  const [{ id: boardId }] = await call<{ id: number }[]>(
    request,
    `${apiURL}/api/v2/boards`,
    { headers },
  );
  const board = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    {
      headers,
    },
  );
  const statusId = board.columns.find(
    ({ code }) => code === "PENDING",
  )!.statusId;

  const made = await request.post(`${apiURL}/api/v2/tasks`, {
    headers,
    data: {
      boardId,
      statusId,
      title: "Ny forside",
      assigneeId: userId,
      dueDate: "2020-01-06",
    },
  });
  expect(made.status()).toBe(201);
  const { task } = (await made.json()) as { task: { id: number } };
  await call(request, `${apiURL}/api/v2/tasks/${task.id}/checklist`, {
    method: "POST",
    headers,
    data: { text: "Manus" },
  });
  // The old app's text and a file, written the way the old app writes them.
  const updated = await request.put(`${apiURL}/api/todos/${task.id}`, {
    headers,
    multipart: {
      todo: JSON.stringify({
        description: "Kort tekst.",
        content:
          `<p>Uten <strong>lyd</strong>.</p><ol><li data-list="bullet">${ui}Kort</li><li data-list="bullet">${ui}Stille</li></ol>` +
          `<p><img src="/nowhere.png" onerror="window.__xss = 1"></p><script>window.__xss = 2</script>`,
        tags: ["Design"],
      }),
      files: {
        name: "manus.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 a small file"),
      },
    },
  });
  expect(updated.ok(), "PUT /api/todos/{id}").toBe(true);

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}`);

  await page.getByRole("button", { name: "Ny forside", exact: true }).click();
  await expect(page).toHaveURL(`/en/boards/${boardId}?task=${task.id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Ny forside");
  await expect(dialog.locator("dl dd")).toHaveText([
    "Pending",
    // What a task made through v2 gets, and the old app's update keeps.
    "Medium",
    // With the hint of the clear button beside the date (editing, APP-2).
    "Jan 6, 2020, overdueRemove to save without a due date",
    // The tag, with the button that adds one (editing, APP-4).
    "DesignAdd",
    "KNKari Nordmann",
  ]);
  const text = dialog.locator("[data-task-text]");
  await expect(text.locator("p").first()).toHaveText("Kort tekst.");
  await expect(text.locator("ul > li")).toHaveText(["Kort", "Stille"]);
  await expect(text.locator("img, script, ol")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as { __xss?: number }).__xss),
  ).toBeUndefined();
  // The item is a checkbox named by its text (APP-3), not ticked.
  const box = dialog
    .locator("section", { hasText: "Checklist" })
    .getByRole("checkbox");
  await expect(box).toHaveCount(1);
  await expect(box).toHaveAccessibleName("Manus");
  await expect(box).not.toBeChecked();
  await expect(
    dialog.locator("section", { hasText: "Attachments" }).locator("li"),
  ).toHaveText([/^PDFmanus\.pdf\d+ byte$/]);

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`/en/boards/${boardId}`);

  // A task that is not there.
  await page.goto(`/en/boards/${boardId}?task=999999999`);
  await expect(dialog).toHaveAccessibleName("Task not found");
});
