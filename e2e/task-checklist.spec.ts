import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

import {
  addBoard,
  checklistInStub,
  existingAccount,
  patchesInStub,
  signIn,
  type StubBoardAnswer,
  type TestAccount,
} from "./support/account";

// The checklist in the task panel (APP-3), against the stub API: every change
// is written at once, not behind Save, and never makes the form unsaved.

const panel = (page: Page) =>
  page.getByRole("dialog", { includeHidden: false });
const form = (page: Page) => page.locator("[data-task-form]");
const checklist = (page: Page) => panel(page).locator("[data-checklist]");
const addField = (page: Page) =>
  panel(page).getByRole("textbox", { name: "New checklist item" });
/** The items' texts, top first, as their checkboxes name them. */
const items = (page: Page) => checklist(page).getByRole("checkbox");
const item = (page: Page, text: string) =>
  checklist(page).getByRole("checkbox", { name: text, exact: true });
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

/** Signs in and opens the task, with these items, straight from the address. */
async function openTask(
  page: Page,
  request: APIRequestContext,
  checklistItems: { text: string; done: boolean }[],
): Promise<{ account: TestAccount; board: StubBoardAnswer; id: number }> {
  const account = await existingAccount(request);
  const board = await addBoard(request, account, "Launch", [
    { status: "CREATED", title: "Plan the launch", checklistItems },
  ]);
  const id = board.columns.flatMap(({ cards }) => cards)[0].id;
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}?task=${id}`);
  await expect(form(page)).toBeVisible();
  return { account, board, id };
}

/** Waits until the stub has `count` checklist writes, and gives them. */
async function writes(
  request: APIRequestContext,
  account: TestAccount,
  count: number,
) {
  await expect
    .poll(async () => (await checklistInStub(request, account)).length)
    .toBe(count);
  return checklistInStub(request, account);
}

/** Every write of the page's has been answered. */
async function settled(page: Page) {
  await expect(checklist(page).locator("[aria-busy]")).toHaveCount(0);
}

test.describe("The checklist in the task panel", () => {
  test("adds items with Enter, one after another, and the card counts them", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: true },
    ]);
    await addField(page).fill("Send the invite");
    await page.keyboard.press("Enter");
    // The field is empty at once and keeps the focus, for the next one.
    await expect(addField(page)).toHaveValue("");
    await expect(addField(page)).toBeFocused();
    await addField(page).fill("Order food");
    await page.keyboard.press("Enter");

    await expect(items(page)).toHaveCount(3);
    await settled(page);
    expect(await writes(request, account, 2)).toEqual([
      { method: "POST", itemId: null, body: { text: "Send the invite" } },
      { method: "POST", itemId: null, body: { text: "Order food" } },
    ]);
    await expect(checklist(page).locator("..")).toContainText("1 of 3");
    // Written at once: nothing for the form to save.
    await expect(form(page).getByText("Unsaved changes")).toBeHidden();
    await expect(
      form(page).getByRole("button", { name: "Save" }),
    ).toBeDisabled();

    // The card on the board counts them, read from the server.
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(
      card(page, "Plan the launch").getByText("1/3", { exact: true }),
    ).toBeVisible();
  });

  test("ticks, renames and deletes items, and Escape in a rename keeps the panel", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: false },
      { text: "Send the invite", done: false },
      { text: "Order food", done: false },
    ]);
    await item(page, "Book the room").check();
    await expect(item(page, "Book the room")).toBeChecked();

    // Escape leaves the rename, not the panel, and saves nothing.
    await panel(page)
      .getByRole("button", { name: "Rename Send the invite" })
      .click();
    const rename = panel(page).getByRole("textbox", {
      name: "New text for Send the invite",
    });
    await expect(rename).toBeFocused();
    await rename.fill("Something else");
    await page.keyboard.press("Escape");
    await expect(rename).toBeHidden();
    await expect(panel(page)).toBeVisible();
    await expect(item(page, "Send the invite")).toBeVisible();
    await expect(
      panel(page).getByRole("button", { name: "Rename Send the invite" }),
    ).toBeFocused();

    // Enter saves it, and the focus goes back to the item.
    await page.keyboard.press("Enter");
    await rename.fill("  Send the invites ");
    await page.keyboard.press("Enter");
    await expect(item(page, "Send the invites")).toBeVisible();
    await expect(
      panel(page).getByRole("button", { name: "Rename Send the invites" }),
    ).toBeFocused();

    // Deleted: the focus goes to the item that takes its place.
    await panel(page)
      .getByRole("button", { name: "Delete Send the invites" })
      .click();
    await expect(items(page)).toHaveCount(2);
    await expect(item(page, "Order food")).toBeFocused();
    await settled(page);

    const sent = await writes(request, account, 3);
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ["PATCH", { done: true }],
      ["PATCH", { text: "Send the invites" }],
      ["DELETE", null],
    ]);
    await expect(form(page).getByText("Unsaved changes")).toBeHidden();

    // As the API has it, after a reload.
    await page.reload();
    await expect(items(page)).toHaveCount(2);
    await expect(item(page, "Book the room")).toBeChecked();
    await expect(item(page, "Order food")).not.toBeChecked();
  });

  test("keeps a title being edited when the checklist is written", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: false },
    ]);
    const title = form(page).getByRole("textbox", { name: "Title" });
    await title.fill("Plan the big launch");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();

    await item(page, "Book the room").check();
    await addField(page).fill("Send the invite");
    await page.keyboard.press("Enter");
    await settled(page);
    await writes(request, account, 2);

    // The page was read again after each write: the edit is still there,
    // still unsaved, and still the only change to save.
    await expect(title).toHaveValue("Plan the big launch");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();
    await form(page).getByRole("button", { name: "Save" }).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await patchesInStub(request, account)).toEqual([
      { title: "Plan the big launch" },
    ]);
  });

  test("moves an item with the keyboard, and Escape while moving keeps the panel", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: false },
      { text: "Send the invite", done: false },
      { text: "Order food", done: false },
    ]);
    const handle = panel(page).getByRole("button", {
      name: "Move Book the room",
    });
    const live = checklist(page).locator("[aria-live]");

    // Picked up and put back: nothing is written, the panel stays.
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(live).toContainText("Picked up Book the room");
    // The drag listens for keys in a timeout of its own once it is held.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.keyboard.press("Escape");
    await expect(live).toContainText("Moving Book the room was cancelled");
    await expect(panel(page)).toBeVisible();

    await handle.focus();
    await page.keyboard.press("Space");
    await expect(live).toContainText("Picked up Book the room");
    // The drag listens for the arrow keys in a timeout of its own.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.keyboard.press("ArrowDown");
    await expect(live).toContainText("Book the room is now item 2 of 3");
    await page.keyboard.press("Space");
    await expect(items(page).first()).toHaveAccessibleName("Send the invite");
    await expect(items(page).nth(1)).toHaveAccessibleName("Book the room");
    await settled(page);

    const sent = await writes(request, account, 1);
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ["PUT", { index: 1 }],
    ]);
    await page.reload();
    await expect(items(page).nth(1)).toHaveAccessibleName("Book the room");
  });

  test("says when the checklist is full, and the item is not added", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: false },
    ]);
    await checklistInStub(request, account, { max: 1 });
    await addField(page).fill("One too many");
    await page.keyboard.press("Enter");
    await expect(
      checklist(page).getByRole("alert").filter({ hasText: "full" }),
    ).toBeVisible();
    await expect(items(page)).toHaveCount(1);
  });

  test("keeps the focus in the field when the item added fills the checklist", async ({
    page,
    request,
  }) => {
    await openTask(
      page,
      request,
      Array.from({ length: 99 }, (_, at) => ({
        text: `Item ${at + 1}`,
        done: false,
      })),
    );
    await addField(page).fill("Item 100");
    await page.keyboard.press("Enter");
    await expect(items(page)).toHaveCount(100);
    await expect(
      checklist(page).getByText("The checklist is full: 100 items."),
    ).toBeVisible();
    await expect(addField(page)).toBeFocused();
    // Enter in the full list adds nothing, and says why.
    await addField(page).pressSequentially("One too many");
    await page.keyboard.press("Enter");
    await expect(
      checklist(page).locator('[data-checklist-error="full"]'),
    ).toBeVisible();
    await expect(items(page)).toHaveCount(100);
  });

  test("a rename the API would not take keeps the field and what was typed", async ({
    page,
    request,
  }) => {
    await openTask(page, request, [{ text: "Book the room", done: false }]);
    await panel(page)
      .getByRole("button", { name: "Rename Book the room" })
      .click();
    const rename = panel(page).getByRole("textbox", {
      name: "New text for Book the room",
    });
    await rename.fill("   ");
    await page.keyboard.press("Enter");
    await expect(
      checklist(page).locator('[data-checklist-error="invalid"]'),
    ).toBeVisible();
    await expect(rename).toBeFocused();
    await expect(rename).toHaveValue("   ");
    await rename.fill("Book the big room");
    await page.keyboard.press("Enter");
    await expect(item(page, "Book the big room")).toBeVisible();
    await expect(
      checklist(page).locator("[data-checklist-error]"),
    ).toBeHidden();
  });

  test("says when a write fails, and shows what is saved", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, [
      { text: "Book the room", done: false },
    ]);
    await checklistInStub(request, account, { failing: 1, late: 300 });
    await item(page, "Book the room").check();
    // Shown at once, while it is written.
    await expect(item(page, "Book the room")).toBeChecked();
    await expect(checklist(page).getByRole("alert")).toHaveText(
      "The change could not be saved. Try again.",
    );
    await expect(item(page, "Book the room")).not.toBeChecked();
  });
});
