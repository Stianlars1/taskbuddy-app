import { expect, type Page, test } from "@playwright/test";

import { stubURL } from "./support/addresses";
import {
  addBoard,
  existingAccount,
  patchesInStub,
  signIn,
  type TestAccount,
} from "./support/account";

// Tags in the task panel (APP-4), against the stub API: set by name, behind
// Save like the other fields.

const panel = (page: Page) =>
  page.getByRole("dialog", { includeHidden: false });
const form = (page: Page) => page.locator("[data-task-form]");
/** The task's tags in the panel, as edited. */
const chips = (page: Page) => panel(page).locator("[data-tag]");
const addButton = (page: Page) => panel(page).locator("[data-field=tags-add]");
const field = (page: Page) =>
  page.getByRole("combobox", { name: "Find or create a tag" });
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

async function openTask(page: Page): Promise<{
  account: TestAccount;
  boardId: number;
  id: number;
}> {
  const account = await existingAccount(page.request);
  const board = await addBoard(page.request, account, "Tags", [
    { status: "CREATED", title: "Plan the launch", tags: ["Design", "Kunde"] },
    // Gives the user a tag this task does not have.
    { status: "IN_PROGRESS", title: "Pay the bills", tags: ["Økonomi"] },
  ]);
  const id = board.columns
    .flatMap(({ cards }) => cards)
    .find(({ title }) => title === "Plan the launch")!.id;
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}?task=${id}`);
  await expect(form(page)).toBeVisible();
  return { account, boardId: board.id, id };
}

test.describe("Tags in the task panel", () => {
  test("adds one of the user's tags and a new one, removes one, and saves the names", async ({
    page,
  }) => {
    const { account, id } = await openTask(page);
    await expect(chips(page)).toHaveText(["Design", "Kunde"]);

    await panel(page)
      .getByRole("button", { name: "Remove the tag Kunde" })
      .click();
    await expect(chips(page)).toHaveText(["Design"]);

    await addButton(page).click();
    await field(page).fill("øko");
    // The user's own tag, in its own spelling.
    await page.getByRole("option", { name: "Økonomi" }).click();
    await expect(chips(page)).toHaveText(["Design", "Økonomi"]);

    await addButton(page).click();
    await field(page).fill("  Lansering ");
    await page.getByRole("option", { name: "Create “Lansering”" }).click();
    await expect(chips(page)).toHaveText(["Design", "Økonomi", "Lansering"]);
    await expect(panel(page).getByText("Unsaved changes")).toBeVisible();

    await panel(page).getByRole("button", { name: "Save" }).click();
    await expect(
      panel(page).getByText("Saved.", { exact: true }),
    ).toBeVisible();
    expect(await patchesInStub(page.request, account)).toEqual([
      { tags: ["Design", "Økonomi", "Lansering"] },
    ]);
    // The card on the board, behind the panel, is read again.
    await expect(page.locator(`[data-card-id="${id}"]`)).toContainText(
      "Lansering",
    );

    await page.reload();
    await expect(chips(page)).toHaveText(["Design", "Økonomi", "Lansering"]);
  });

  test("a name the user has a tag for takes that tag, with Enter", async ({
    page,
  }) => {
    await openTask(page);
    await addButton(page).click();
    await field(page).fill("ØKONOMI");
    // No "Create": the user has the tag already.
    await expect(page.getByRole("option")).toHaveText(["Økonomi"]);
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveText(["Design", "Kunde", "Økonomi"]);

    // A name the task has, in another case: said so, not offered.
    await addButton(page).click();
    await field(page).fill("design");
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(
      page.getByText("The task has this tag already."),
    ).toBeVisible();
  });

  test("the user's matching tags come first, Enter takes the first of them, and Create is last", async ({
    page,
  }) => {
    await openTask(page);
    await addButton(page).click();
    // A prefix of the user's own tag: not a new tag "øko".
    await field(page).fill("øko");
    await expect(page.getByRole("option")).toHaveText([
      "Økonomi",
      "Create “øko”",
    ]);
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveText(["Design", "Kunde", "Økonomi"]);

    // With no tag of the user's to match, Enter makes the new one.
    await addButton(page).click();
    await field(page).fill("Lansering");
    await expect(page.getByRole("option")).toHaveText(["Create “Lansering”"]);
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveText([
      "Design",
      "Kunde",
      "Økonomi",
      "Lansering",
    ]);
  });

  test("nothing is added while the user's tags are read, so no second tag of another case", async ({
    page,
  }) => {
    const { account } = await openTask(page);
    const late = await page.request.post(`${stubURL}/stub/tags-late`, {
      data: { email: account.email, ms: 1500 },
    });
    expect(late.status()).toBe(200);
    await addButton(page).click();
    await field(page).fill("økonomi");
    await expect(page.getByText("Reading your tags …")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveText(["Design", "Kunde"]);
    // Read: the user's own tag, in its own spelling.
    await expect(page.getByRole("option")).toHaveText(["Økonomi"]);
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveText(["Design", "Kunde", "Økonomi"]);
  });

  test("Cancel drops the tags' changes, and nothing is sent", async ({
    page,
  }) => {
    const { account } = await openTask(page);
    await panel(page)
      .getByRole("button", { name: "Remove the tag Design" })
      .click();
    await expect(chips(page)).toHaveText(["Kunde"]);
    // Cancel drops the changes without asking, as for the other fields.
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toBeHidden();
    expect(await patchesInStub(page.request, account)).toEqual([]);

    await card(page, "Plan the launch").click();
    await expect(chips(page)).toHaveText(["Design", "Kunde"]);
  });

  test("saving only the tags leaves the other fields out of the patch", async ({
    page,
  }) => {
    const { account } = await openTask(page);
    await panel(page)
      .getByRole("button", { name: "Remove the tag Kunde" })
      .click();
    await panel(page)
      .getByRole("button", { name: "Remove the tag Design" })
      .click();
    await expect(chips(page)).toHaveCount(0);
    await expect(addButton(page)).toHaveText("Add a tag");
    await panel(page).getByRole("button", { name: "Save" }).click();
    await expect(
      panel(page).getByText("Saved.", { exact: true }),
    ).toBeVisible();
    expect(await patchesInStub(page.request, account)).toEqual([{ tags: [] }]);
  });
});
