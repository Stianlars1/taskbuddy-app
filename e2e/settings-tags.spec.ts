import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
  signIn,
  type StubBoardAnswer,
  tagsInStub,
  tagWritesInStub,
  type TestAccount,
} from "./support/account";
import { stubURL } from "./support/addresses";

// Settings › Tags (APP-5), against the stub API: every tag of the user's with
// how many tasks have it, a rename and a colour from a dialog, a delete after
// a confirm. The board, the filter, the task panel and the search show the
// new name and colour when the user goes there, without a reload.

const section = (page: Page) => page.locator("section#tags");
const list = (page: Page) =>
  section(page).getByRole("list", { name: "Your tags" });
const row = (page: Page, name: string) =>
  list(page)
    .getByRole("listitem")
    .filter({ hasText: new RegExp(`^${name}`) });
const names = (page: Page) =>
  list(page).getByRole("listitem").locator("[data-slot=tag-name]");
const editDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Edit the tag" });
const deleteDialog = (page: Page) => page.getByRole("alertdialog");
const nameField = (page: Page) =>
  editDialog(page).getByRole("textbox", { name: "Name" });
const status = (page: Page) => section(page).getByRole("status");

/** The chips of the card with this title on the board. */
const cardTags = (page: Page, title: string) =>
  page
    .getByRole("button", { name: title, exact: true })
    .getByRole("list", { name: "Tags" })
    .getByRole("listitem");

function idOf(board: StubBoardAnswer, title: string): number {
  const found = board.columns
    .flatMap(({ cards }) => cards)
    .find((one) => one.title === title);
  if (!found) throw new Error(`No card "${title}".`);
  return found.id;
}

/**
 * An account with six tags: "Ops" on no task, "Kunde" with a colour of its
 * own (red), and four on the cards of the board "Launch".
 */
async function withTags(page: Page): Promise<{
  account: TestAccount;
  board: StubBoardAnswer;
}> {
  const account = await existingAccount(page.request);
  await tagsInStub(page.request, account, {
    tags: [{ name: "Ops" }, { name: "Kunde", color: "red" }],
  });
  const board = await addBoard(page.request, account, "Launch", [
    {
      status: "CREATED",
      title: "New front page",
      tags: ["Design", "Website", "Kunde"],
    },
    {
      status: "IN_PROGRESS",
      title: "Fix the footer",
      tags: ["Bug", "Website"],
    },
    { status: "COMPLETED", title: "Logo", tags: ["Design", "Økonomi"] },
  ]);
  await signIn(page, account);
  await page.goto("/en/settings#tags");
  await expect(list(page)).toBeVisible();
  return { account, board };
}

/** Opens a dialog from a row's button; a click before hydration is lost. */
async function open(trigger: Locator, dialog: Locator) {
  await expect(async () => {
    if (!(await dialog.isVisible())) await trigger.click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
}

async function openEdit(page: Page, name: string) {
  await open(
    section(page).getByRole("button", { name: `Edit ${name}`, exact: true }),
    editDialog(page),
  );
}

/** From now on the account's reads of its tags take `ms`. */
async function tagsLate(page: Page, { email }: TestAccount, ms: number) {
  const response = await page.request.post(`${stubURL}/stub/tags-late`, {
    data: { email, ms },
  });
  expect(response.status()).toBe(200);
}

async function openDelete(page: Page, name: string) {
  await open(
    section(page).getByRole("button", { name: `Delete ${name}`, exact: true }),
    deleteDialog(page),
  );
}

test.describe("Settings › Tags", () => {
  test("lists every tag with its tasks, four first, a tag on no task too", async ({
    page,
  }) => {
    await withTags(page);
    await expect(names(page)).toHaveText(["Bug", "Design", "Kunde", "Økonomi"]);
    await expect(row(page, "Design")).toContainText("2 tasks");
    await expect(row(page, "Bug")).toContainText("1 task");
    const more = section(page).getByRole("button", { name: "Show all 6" });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    // By name ignoring case, as the stub sorts (localeCompare). The API sorts
    // by lower(name) in the database's collation, which may put "Ops" before
    // "Økonomi": the app keeps the order it is given, so only this
    // expectation depends on the stub.
    await expect(names(page)).toHaveText([
      "Bug",
      "Design",
      "Kunde",
      "Økonomi",
      "Ops",
      "Website",
    ]);
    await expect(row(page, "Ops")).toContainText("0 tasks");
    // The stored colour wins over the name's: Kunde is red.
    await expect(row(page, "Kunde").locator("[data-slot=tag-dot]")).toHaveClass(
      /bg-tg-red-foreground/,
    );
    await section(page).getByRole("button", { name: "Show fewer" }).click();
    await expect(names(page)).toHaveCount(4);
  });

  test("a tag on no task is not offered by the board's filter", async ({
    page,
  }) => {
    const { board } = await withTags(page);
    await page.goto(`/en/boards/${board.id}`);
    await page.getByRole("button", { name: /^Filter/ }).click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Design" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Ops" }),
    ).toHaveCount(0);
  });

  test("renames and recolours a tag, and the board, filter, panel and search show it", async ({
    page,
  }) => {
    const { account, board } = await withTags(page);
    await openEdit(page, "Design");
    await expect(nameField(page)).toHaveValue("Design");
    await nameField(page).fill("Design work");
    await editDialog(page).getByRole("radio", { name: "Purple" }).check();
    await editDialog(page).getByRole("button", { name: "Save" }).click();

    await expect(editDialog(page)).toBeHidden();
    await expect(status(page)).toHaveText("“Design work” is saved.");
    await expect(row(page, "Design work")).toContainText("2 tasks");
    await expect(
      row(page, "Design work").locator("[data-slot=tag-dot]"),
    ).toHaveClass(/bg-tg-violet-foreground/);
    // The focus is back on the row's Edit.
    await expect(
      section(page).getByRole("button", { name: "Edit Design work" }),
    ).toBeFocused();
    // Only what changed was sent.
    const sent = await tagWritesInStub(page.request, account);
    expect(sent.map(({ method, body }) => ({ method, body }))).toEqual([
      { method: "PATCH", body: { name: "Design work", color: "violet" } },
    ]);

    // To the board by its link in the sidebar: no reload.
    await page
      .getByRole("navigation")
      .getByRole("link", { name: /^Launch/ })
      .first()
      .click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    const chip = cardTags(page, "New front page").filter({
      hasText: "Design work",
    });
    await expect(chip).toHaveClass(/bg-tg-violet/);
    await expect(cardTags(page, "Logo").first()).toHaveText("Design work");

    await page.getByRole("button", { name: /^Filter/ }).click();
    const option = page
      .getByRole("menu")
      .getByRole("menuitemcheckbox", { name: "Design work" });
    await expect(option.locator("[data-slot=tag-dot]")).toHaveClass(
      /bg-tg-violet-foreground/,
    );
    await page.keyboard.press("Escape");

    await page.goto(
      `/en/boards/${board.id}?task=${idOf(board, "New front page")}`,
    );
    const panelChip = page
      .getByRole("dialog")
      .locator('[data-tag="Design work"]');
    await expect(panelChip).toHaveClass(/bg-tg-violet/);
    await page.keyboard.press("Escape");

    await expect(
      page.getByRole("banner").locator("[data-slot=kbd]").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Search tasks" }).click();
    await page
      .getByRole("combobox", { name: "Search tasks" })
      .fill("Design work");
    const hit = page.getByRole("option", { name: /Logo/ });
    await expect(hit.getByText("Design work")).toHaveClass(/bg-tg-violet/);
  });

  test("a name the user has on another tag is said on the field, and nothing is merged", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await openEdit(page, "Design");
    await nameField(page).fill("bug");
    const green = editDialog(page).getByRole("radio", { name: "Green" });
    await green.check();
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page).getByRole("alert")).toHaveText(
      "You already have a tag called “bug”. Pick another name.",
    );
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveAttribute("aria-invalid", "true");
    // The draft stays, name and colour, to be changed and tried again.
    await expect(nameField(page)).toHaveValue("bug");
    await expect(green).toBeChecked();
    // Typing takes the error away.
    await nameField(page).fill("Design 2");
    await expect(editDialog(page).getByRole("alert")).toHaveCount(0);
    await editDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(names(page)).toHaveText(["Bug", "Design", "Kunde", "Økonomi"]);
    expect(await tagWritesInStub(page.request, account)).toHaveLength(1);
    // Cancel threw the draft away: the dialog opens with what is saved.
    await openEdit(page, "Design");
    await expect(nameField(page)).toHaveValue("Design");
    await expect(green).not.toBeChecked();
  });

  test("an empty or too long name is refused before anything is sent", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await openEdit(page, "Design");
    await nameField(page).fill("   ");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page).getByRole("alert")).toHaveText(
      "Enter a name.",
    );
    await nameField(page).fill("x".repeat(256));
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page).getByRole("alert")).toHaveText(
      "The name can have at most 255 characters.",
    );
    // Nothing changed: Save closes the dialog and sends nothing.
    await nameField(page).fill("Design");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page)).toBeHidden();
    expect(await tagWritesInStub(page.request, account)).toEqual([]);
  });

  test("a long name is cut in the row, and whole for a screen reader and in the dialogs", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    const long =
      `Kvartalsrapport ${"for styret og revisjonen ".repeat(8)}`.trim();
    await tagsInStub(page.request, account, { tags: [{ name: long }] });
    await signIn(page, account);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/settings#tags");
    const shown = names(page).first();
    // All of it is the text, though only a part is seen.
    await expect(shown).toHaveText(long);
    expect(
      await shown.evaluate((one) => one.scrollWidth > one.clientWidth),
    ).toBe(true);
    await expect(
      section(page).getByRole("button", { name: `Edit ${long}`, exact: true }),
    ).toBeVisible();
    await openEdit(page, long);
    await expect(nameField(page)).toHaveValue(long);
    await editDialog(page).getByRole("button", { name: "Cancel" }).click();
    await openDelete(page, long);
    // The question wraps: the whole name is seen.
    const title = deleteDialog(page).getByRole("heading");
    await expect(title).toHaveText(`Delete “${long}”?`);
    expect(
      await title.evaluate((one) => one.scrollWidth <= one.clientWidth),
    ).toBe(true);
  });

  test("the focus waits for the list read again, however late it comes", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    // Slower than any frame budget: the dialog closes long before the list
    // without the tag is drawn.
    await tagsLate(page, account, 3500);
    await openDelete(page, "Design");
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    await expect(deleteDialog(page)).toBeHidden();
    await expect(names(page)).toHaveText(["Bug", "Kunde", "Økonomi", "Ops"], {
      timeout: 10_000,
    });
    await expect(
      section(page).getByRole("button", { name: "Delete Kunde" }),
    ).toBeFocused();

    // An edit of a tag deleted elsewhere, as late.
    await openEdit(page, "Bug");
    await tagsInStub(page.request, account, { remove: ["Bug"] });
    await nameField(page).fill("Defect");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page)).toBeHidden();
    await expect(names(page)).toHaveText(
      ["Kunde", "Økonomi", "Ops", "Website"],
      {
        timeout: 10_000,
      },
    );
    await expect(
      section(page).getByRole("button", { name: "Delete Kunde" }),
    ).toBeFocused();
  });

  test("a late list leaves the focus where the user has moved it meanwhile", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await tagsLate(page, account, 4000);
    const elsewhere = page.getByLabel("Current password");

    // A delete: the dialog closes before the list without the tag comes.
    await openDelete(page, "Design");
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    await expect(deleteDialog(page)).toBeHidden();
    await elsewhere.focus();
    await expect(names(page)).toHaveText(["Bug", "Kunde", "Økonomi", "Ops"], {
      timeout: 15_000,
    });
    // The list is drawn: give a late focus move its chance.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => setTimeout(done, 300)),
        ),
    );
    await expect(elsewhere).toBeFocused();

    // A new name past the first four, as late.
    await openEdit(page, "Bug");
    await nameField(page).fill("Zulu");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page)).toBeHidden({ timeout: 15_000 });
    await elsewhere.focus();
    await expect(names(page).first()).toHaveText("Kunde", { timeout: 15_000 });
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => setTimeout(done, 300)),
        ),
    );
    await expect(elsewhere).toBeFocused();
  });

  test("a late list leaves the focus in another tag's dialog the user has opened meanwhile", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await tagsLate(page, account, 4000);
    // Behind an open dialog the list is hidden from the accessibility tree:
    // its names by their slot.
    const behind = section(page).locator("li [data-slot=tag-name]");
    const settle = () =>
      page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => setTimeout(done, 300)),
          ),
      );

    // After a delete: the user edits another tag before the list comes.
    await openDelete(page, "Design");
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    await expect(deleteDialog(page)).toBeHidden();
    await openEdit(page, "Kunde");
    await page.keyboard.type("XY");
    await expect(behind).toHaveText(["Bug", "Kunde", "Økonomi", "Ops"], {
      timeout: 15_000,
    });
    await settle();
    await page.keyboard.type("Z");
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue("XYZ");
    await editDialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(editDialog(page)).toBeHidden();

    // After a new name past the first four, as late.
    await openEdit(page, "Bug");
    await nameField(page).fill("Zulu");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page)).toBeHidden({ timeout: 15_000 });
    await openEdit(page, "Kunde");
    await page.keyboard.type("XY");
    await expect(behind.first()).toHaveText("Kunde", { timeout: 15_000 });
    await settle();
    await page.keyboard.type("Z");
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue("XYZ");
  });

  test("a tag saved earlier does not open the list by itself later", async ({
    page,
  }) => {
    const { board } = await withTags(page);
    // A colour only: the focus is back on its Edit.
    await openEdit(page, "Kunde");
    await editDialog(page).getByRole("radio", { name: "Green" }).check();
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(status(page)).toHaveText("“Kunde” is saved.");
    await expect(
      section(page).getByRole("button", { name: "Edit Kunde" }),
    ).toBeFocused();
    // A new name that keeps it in the first four.
    await openEdit(page, "Bug");
    await nameField(page).fill("Bugs");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(status(page)).toHaveText("“Bugs” is saved.");
    const more = section(page).getByRole("button", { name: "Show all 6" });
    await expect(more).toHaveAttribute("aria-expanded", "false");

    // Four new tags that sort before it, made on a task; then back to
    // Settings in the app, which keeps the page as it was left.
    await page
      .getByRole("navigation")
      .getByRole("link", { name: /^Launch/ })
      .first()
      .click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await page
      .getByRole("button", { name: "Fix the footer", exact: true })
      .click();
    const panel = page.getByRole("dialog");
    for (const one of ["Aa", "Ab", "Ac", "Ad"]) {
      await panel.locator("[data-field=tags-add]").click();
      await page
        .getByRole("combobox", { name: "Find or create a tag" })
        .fill(one);
      await page.getByRole("option", { name: `Create “${one}”` }).click();
    }
    await panel.getByRole("button", { name: "Save" }).click();
    await expect(panel.getByText("Unsaved changes")).toHaveCount(0);
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/settings/);
    await expect(names(page)).toHaveText(["Aa", "Ab", "Ac", "Ad"]);
    await expect(
      section(page).getByRole("button", { name: "Show all 10" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  test("a new name that moves the tag past the first four shows all, with the focus on its Edit", async ({
    page,
  }) => {
    await withTags(page);
    await openEdit(page, "Bug");
    await nameField(page).fill("Zulu");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(status(page)).toHaveText("“Zulu” is saved.");
    await expect(
      section(page).getByRole("button", { name: "Show fewer" }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(
      section(page).getByRole("button", { name: "Edit Zulu" }),
    ).toBeFocused();
    await expect(names(page).last()).toHaveText("Zulu");
    // The user can fold the list again.
    await section(page).getByRole("button", { name: "Show fewer" }).click();
    await expect(names(page)).toHaveCount(4);
  });

  test("a tag with no colour of its own keeps the one the dialog showed when renamed", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await openEdit(page, "Bug");
    const shown = await editDialog(page)
      .getByRole("radio", { checked: true })
      .getAttribute("value");
    await nameField(page).fill("Defect");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(editDialog(page)).toBeHidden();
    await expect(
      row(page, "Defect").locator("[data-slot=tag-dot]"),
    ).toHaveClass(new RegExp(`bg-tg-${shown}-foreground`));
    const sent = await tagWritesInStub(page.request, account);
    expect(sent.at(-1)?.body).toEqual({ name: "Defect", color: shown });
  });

  test("Escape and Cancel do not close the dialog while a change is on its way", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await tagWritesInStub(page.request, account, { ms: 4000 });
    await openEdit(page, "Bug");
    await nameField(page).fill("Defect");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    await expect(
      editDialog(page).getByRole("button", { name: "Saving…" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    // Cancel is aria-disabled meanwhile, which Playwright would wait out:
    // the click is the point here.
    await editDialog(page)
      .getByRole("button", { name: "Cancel" })
      .click({ force: true });
    // Open, not on its way out: a closing dialog is still visible while it
    // fades.
    await expect(editDialog(page)).toHaveAttribute("data-state", "open");
    // Its answer closes it.
    await expect(editDialog(page)).toBeHidden({ timeout: 10_000 });
    await expect(status(page)).toHaveText("“Defect” is saved.");
  });

  test("the tag field offers a tag of the user's in its own colour", async ({
    page,
  }) => {
    const { board } = await withTags(page);
    // "Kunde" is red of its own, and not on this task.
    await page.goto(
      `/en/boards/${board.id}?task=${idOf(board, "Fix the footer")}`,
    );
    await page.locator("[data-field=tags-add]").click();
    await expect(
      page
        .getByRole("option", { name: "Kunde" })
        .locator("[data-slot=tag-dot]"),
    ).toHaveClass(/bg-tg-red-foreground/);
  });

  test("a busy tag can be tried again, and each failure has its own text", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await tagWritesInStub(page.request, account, {
      fail: ["TAG_BUSY", "INTERNAL_ERROR", "away"],
    });
    await openEdit(page, "Bug");
    await nameField(page).fill("Defect");
    const save = editDialog(page).getByRole("button", { name: "Save" });
    const alert = editDialog(page).getByRole("alert");

    await save.click();
    await expect(alert).toHaveText(
      "The tag is being changed somewhere else right now. Try again.",
    );
    await save.click();
    await expect(alert).toHaveText("We couldn't save the change. Try again.");
    await save.click();
    await expect(alert).toHaveText(
      "We got no answer. The list is read again: see whether the change made it.",
    );
    // The dialog stayed, with what was typed: one more try saves it.
    await expect(nameField(page)).toHaveValue("Defect");
    await save.click();
    await expect(editDialog(page)).toBeHidden();
    await expect(names(page).first()).toHaveText("Defect");
  });

  test("a tag deleted elsewhere is said to be gone, and the list is read again", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await openEdit(page, "Bug");
    // Deleted by another tab while the dialog is open.
    await tagsInStub(page.request, account, { remove: ["Bug"] });
    await nameField(page).fill("Defect");
    await editDialog(page).getByRole("button", { name: "Save" }).click();
    // Its row goes, and the dialog with it; the section says why.
    await expect(editDialog(page)).toBeHidden();
    await expect(status(page)).toHaveText(
      "The tag no longer exists. The list is updated.",
    );
    await expect(names(page)).toHaveText(["Design", "Kunde", "Økonomi", "Ops"]);
    // The focus is on the Delete of the row that took its place.
    await expect(
      section(page).getByRole("button", { name: "Delete Design" }),
    ).toBeFocused();
  });

  test("deletes a tag from its tasks after the confirm, and the tasks stay", async ({
    page,
  }) => {
    const { board } = await withTags(page);
    await openDelete(page, "Design");
    await expect(deleteDialog(page)).toContainText("Delete “Design”?");
    await expect(deleteDialog(page)).toContainText(
      "The tag is removed from 2 tasks. The tasks stay. This cannot be undone.",
    );
    // The focus starts on Cancel.
    await expect(
      deleteDialog(page).getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    await expect(deleteDialog(page)).toBeHidden();
    await expect(status(page)).toHaveText("“Design” is deleted.");
    await expect(names(page)).toHaveText(["Bug", "Kunde", "Økonomi", "Ops"]);
    // The focus is on the Delete of the row that took its place.
    await expect(
      section(page).getByRole("button", { name: "Delete Kunde" }),
    ).toBeFocused();

    await page
      .getByRole("navigation")
      .getByRole("link", { name: /^Launch/ })
      .first()
      .click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(cardTags(page, "New front page")).toHaveText([
      "Website",
      "Kunde",
    ]);
    await expect(cardTags(page, "Logo")).toHaveText(["Økonomi"]);
  });

  test("a delete refused as busy can be tried again", async ({ page }) => {
    const { account } = await withTags(page);
    await tagWritesInStub(page.request, account, { fail: ["TAG_BUSY"] });
    await openDelete(page, "Bug");
    const confirm = deleteDialog(page).getByRole("button", {
      name: "Delete the tag",
    });
    await confirm.click();
    await expect(deleteDialog(page).getByRole("alert")).toHaveText(
      "The tag is being changed somewhere else right now. Try again.",
    );
    await confirm.click();
    await expect(deleteDialog(page)).toBeHidden();
    await expect(names(page).first()).toHaveText("Design");
  });

  test("a delete of a tag already deleted elsewhere says it is deleted", async ({
    page,
  }) => {
    const { account } = await withTags(page);
    await openDelete(page, "Bug");
    await tagsInStub(page.request, account, { remove: ["Bug"] });
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    await expect(deleteDialog(page)).toBeHidden();
    await expect(deleteDialog(page).getByRole("alert")).toHaveCount(0);
    await expect(status(page)).toHaveText("“Bug” is deleted.");
    await expect(names(page)).toHaveText(["Design", "Kunde", "Økonomi", "Ops"]);
  });

  test("after the last tag is deleted the focus is on the text that says so", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await tagsInStub(page.request, account, { tags: [{ name: "Solo" }] });
    await signIn(page, account);
    await page.goto("/en/settings#tags");
    await openDelete(page, "Solo");
    await expect(deleteDialog(page)).toContainText(
      "The tag is on no task. The tasks stay.",
    );
    await deleteDialog(page)
      .getByRole("button", { name: "Delete the tag" })
      .click();
    const empty = section(page).getByText("You have no tags yet.");
    await expect(empty).toBeVisible();
    await expect(empty).toBeFocused();
  });

  test("works with the keyboard alone", async ({ page }) => {
    const { account } = await withTags(page);
    const edit = section(page).getByRole("button", { name: "Edit Bug" });
    await expect(async () => {
      await edit.focus();
      await page.keyboard.press("Enter");
      await expect(editDialog(page)).toBeVisible({ timeout: 1000 });
    }).toPass();
    // The name is first, and selected.
    await expect(nameField(page)).toBeFocused();
    await page.keyboard.type("Defect");
    await page.keyboard.press("Tab");
    // The chosen colour is the stop of the group; arrows move the choice.
    const radios = editDialog(page).getByRole("radio");
    await expect(radios.and(page.locator(":focus"))).toHaveCount(1);
    await page.keyboard.press("ArrowRight");
    const checked = await editDialog(page)
      .getByRole("radio", { checked: true })
      .getAttribute("value");
    // Then Cancel, then Save.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(
      editDialog(page).getByRole("button", { name: "Save" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editDialog(page)).toBeHidden();
    await expect(
      section(page).getByRole("button", { name: "Edit Defect" }),
    ).toBeFocused();
    const sent = await tagWritesInStub(page.request, account);
    expect(sent.at(-1)?.body).toEqual({ name: "Defect", color: checked });

    // Delete: Tab to the row's Delete, Enter; Cancel has the focus, Tab to
    // the red button, Enter.
    await page.keyboard.press("Tab");
    await expect(
      section(page).getByRole("button", { name: "Delete Defect" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      deleteDialog(page).getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      deleteDialog(page).getByRole("button", { name: "Delete the tag" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(deleteDialog(page)).toBeHidden();
    await expect(names(page)).toHaveText(["Design", "Kunde", "Økonomi", "Ops"]);
    await expect(
      section(page).getByRole("button", { name: "Delete Design" }),
    ).toBeFocused();
    // Escape closes a dialog and gives the focus back.
    await page.keyboard.press("Enter");
    await expect(deleteDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(deleteDialog(page)).toBeHidden();
    await expect(
      section(page).getByRole("button", { name: "Delete Design" }),
    ).toBeFocused();
  });

  test("says so when the tags cannot be read, and tries again", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await tagsInStub(page.request, account, {
      tags: [{ name: "Solo" }],
      readFails: true,
    });
    await signIn(page, account);
    await page.goto("/en/settings#tags");
    await expect(section(page)).toContainText("We couldn't get your tags.");
    await tagsInStub(page.request, account, { readFails: false });
    await section(page).getByRole("button", { name: "Try again" }).click();
    await expect(names(page)).toHaveText(["Solo"]);
  });
});
