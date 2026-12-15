import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

import {
  addBoard,
  existingAccount,
  inStub,
  signIn,
  type StubBoardAnswer,
  type TestAccount,
} from "./support/account";
import { stubURL } from "./support/addresses";

// Delete in the task panel (APP-3), against the stub API: the task goes to the
// bin (DELETED) with the board's move, and Undo moves it back to its place.
// The board has no lane for the bin, so Undo is the way back.

const panel = (page: Page) =>
  page.getByRole("dialog", { includeHidden: false });
const lane = (page: Page, name: string) => page.getByRole("region", { name });
/** The titles of a lane's cards, top first. */
const titles = (page: Page, name: string) =>
  lane(page, name).getByRole("heading", { level: 3 });
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });
const toast = (page: Page) => page.locator("[data-trash-toast]");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Undo" });

async function openTask(
  page: Page,
  title: string,
): Promise<{ account: TestAccount; board: StubBoardAnswer }> {
  const account = await existingAccount(page.request);
  const board = await addBoard(page.request, account, "Launch", [
    { status: "IN_PROGRESS", title: "Alpha" },
    { status: "IN_PROGRESS", title: "Bravo" },
    { status: "IN_PROGRESS", title: "Charlie" },
    { status: "CREATED", title: "Delta" },
  ]);
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}`);
  await card(page, title).click();
  await expect(panel(page)).toBeVisible();
  return { account, board };
}

/**
 * Moves the task to the top of another column through the stub's API, as a
 * second tab would: the page does not know of it.
 */
async function moveElsewhere(
  request: APIRequestContext,
  account: TestAccount,
  boardId: number,
  title: string,
  code: string,
) {
  const session = await request.post(`${stubURL}/api/auth/sign-in`, {
    data: { email: account.email, password: account.password },
  });
  expect(session.status()).toBe(200);
  const { accessToken } = (await session.json()) as { accessToken: string };
  const headers = { authorization: `Bearer ${accessToken}` };
  const board = (await (
    await request.get(`${stubURL}/api/v2/boards/${boardId}`, { headers })
  ).json()) as {
    version: number;
    columns: {
      statusId: number;
      code: string;
      cards: { id: number; title: string }[];
    }[];
  };
  const moved = board.columns
    .flatMap(({ cards }) => cards)
    .find((one) => one.title === title);
  const to = board.columns.find((column) => column.code === code);
  const response = await request.put(
    `${stubURL}/api/v2/boards/${boardId}/cards/${moved?.id}/position`,
    {
      headers,
      data: { statusId: to?.statusId, index: 0, version: board.version },
    },
  );
  expect(response.status()).toBe(200);
}

async function deleteOpenTask(page: Page) {
  await panel(page).getByRole("button", { name: "Delete task" }).click();
}

test.describe("Deleting a task from the panel", () => {
  test("moves it to Deleted, and Undo puts it back in its place", async ({
    page,
  }) => {
    await openTask(page, "Bravo");
    await deleteOpenTask(page);

    await expect(panel(page)).toBeHidden();
    await expect(page).not.toHaveURL(/task=/);
    await expect(toast(page)).toHaveText(/“Bravo” was moved to Deleted\./);
    // Announced, and the Undo button has the focus.
    await expect(
      page.getByRole("status").filter({ has: toast(page) }),
    ).toBeVisible();
    await expect(undo(page)).toBeFocused();
    await expect(titles(page, "In progress")).toHaveText(["Alpha", "Charlie"]);
    await expect(page.getByText("3 tasks", { exact: true })).toBeVisible();

    await page.keyboard.press("Enter");
    await expect(toast(page)).toHaveText(/“Bravo” is back in In progress\./);
    await expect(titles(page, "In progress")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
    await expect(card(page, "Bravo")).toBeFocused();
    // The focus left the message with the card: it goes after a while.
    await expect(toast(page)).toBeHidden({ timeout: 8_000 });

    // As the API has it.
    await page.reload();
    await expect(titles(page, "In progress")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });

  test("Undo goes through a board changed meanwhile, and can be tried again", async ({
    page,
  }) => {
    const { account } = await openTask(page, "Alpha");
    await deleteOpenTask(page);
    await expect(undo(page)).toBeFocused();

    // Changed twice: not moved back, and Undo is still there.
    await inStub(page.request, account, { heldMoves: 2 });
    await undo(page).click();
    await expect(toast(page)).toContainText(
      "The board was changed somewhere else, so the task was not moved back.",
    );
    // The focus is on Undo again, to try once more.
    await expect(undo(page)).toBeFocused();
    await expect(titles(page, "In progress")).toHaveText(["Bravo", "Charlie"]);

    // Changed once: read again, and moved back.
    await inStub(page.request, account, { heldMoves: 1 });
    await undo(page).click();
    await expect(toast(page)).toHaveText(/“Alpha” is back in In progress\./);
    await expect(titles(page, "In progress")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });

  test("a delete goes through a board changed once meanwhile", async ({
    page,
  }) => {
    const { account } = await openTask(page, "Charlie");
    await inStub(page.request, account, { heldMoves: 1 });
    await deleteOpenTask(page);
    await expect(toast(page)).toHaveText(/“Charlie” was moved to Deleted\./);
    await expect(titles(page, "In progress")).toHaveText(["Alpha", "Bravo"]);
  });

  test("Undo of a task taken out of Deleted elsewhere says so, and keeps the focus in the message", async ({
    page,
  }) => {
    const { account, board } = await openTask(page, "Alpha");
    await deleteOpenTask(page);
    await expect(undo(page)).toBeFocused();
    await moveElsewhere(page.request, account, board.id, "Alpha", "CREATED");

    await page.keyboard.press("Enter");
    await expect(toast(page)).toHaveText(
      /moved out of Deleted somewhere else, and stays where it is\./,
    );
    await expect(
      toast(page).getByRole("button", { name: "Close the message" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toast(page)).toBeHidden();
  });

  test("the message stays while it has the focus, and Escape gives the focus to the board", async ({
    page,
  }) => {
    await openTask(page, "Bravo");
    await deleteOpenTask(page);
    await expect(undo(page)).toBeFocused();
    // Longer than the message is shown for, but it has the focus.
    await page.waitForTimeout(11_000);
    await expect(toast(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(toast(page)).toBeHidden();
    // The card that took its place.
    await expect(card(page, "Charlie")).toBeFocused();
    await expect(titles(page, "In progress")).toHaveText(["Alpha", "Charlie"]);
  });

  test("says when the board changed meanwhile, and keeps the panel open", async ({
    page,
  }) => {
    const { account } = await openTask(page, "Delta");
    await inStub(page.request, account, { heldMoves: 2 });
    await deleteOpenTask(page);
    await expect(panel(page).getByRole("alert")).toHaveText(
      "The board was changed somewhere else. Nothing was deleted; try again.",
    );
    await expect(panel(page)).toBeVisible();
    await expect(toast(page)).toBeHidden();
    // Behind the panel, which hides the board from the accessibility tree.
    await expect(page.locator('[data-lane="CREATED"] h3')).toHaveText([
      "Delta",
    ]);
  });

  test("a delete answered after its panel was closed leaves the panel of the task opened meanwhile open", async ({
    page,
  }) => {
    await openTask(page, "Charlie");
    // The delete is held on its way (a server action is a POST with this
    // header).
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => url.pathname.startsWith("/en/boards/"),
      async (route) => {
        if (await route.request().headerValue("next-action")) await held;
        await route.fallback();
      },
    );
    await deleteOpenTask(page);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();

    // Opened while the delete is on its way: the panel waits for it.
    await card(page, "Alpha").click();
    await expect(panel(page)).toHaveAccessibleName("Loading the task …");
    release();

    await expect(toast(page)).toHaveText(/“Charlie” was moved to Deleted\./);
    const title = panel(page).getByRole("textbox", { name: "Title" });
    await expect(title).toHaveValue("Alpha");
    await expect(page).toHaveURL(/task=/);
    // Still open once the board is read again after the delete.
    await expect(page.locator('[data-lane="IN_PROGRESS"] h3')).toHaveText([
      "Alpha",
      "Bravo",
    ]);
    await expect(title).toHaveValue("Alpha");
  });

  test("drops unsaved edits, and Undo brings the task back as it was saved", async ({
    page,
  }) => {
    await openTask(page, "Charlie");
    await panel(page)
      .getByRole("textbox", { name: "Title" })
      .fill("Charlie, edited");
    await expect(panel(page).getByText("Unsaved changes")).toBeVisible();
    await deleteOpenTask(page);
    // No question first: Undo is the way back.
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(panel(page)).toBeHidden();
    await undo(page).click();
    await expect(titles(page, "In progress")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });
});
