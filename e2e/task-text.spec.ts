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
  patchesInStub,
  signIn,
  type StubCardInput,
  type TestAccount,
} from "./support/account";

// The task's text in the panel (APP-5): one rich-text field, edited with
// Tiptap and saved with the panel's Save, against the stub API.

const form = (page: Page) => page.locator("[data-task-form]");
const save = (page: Page) => form(page).getByRole("button", { name: "Save" });
const editButton = (page: Page) =>
  form(page).getByRole("button", { name: "Edit description" });
const editor = (page: Page) =>
  form(page).getByRole("textbox", { name: "Description" });
const readView = (page: Page) => form(page).locator("[data-task-text]");
const toolbar = (page: Page) =>
  form(page).getByRole("toolbar", { name: "Text formatting" });
const prompt = (page: Page) => page.getByRole("alertdialog");
const mod = process.platform === "darwin" ? "Meta" : "Control";

async function openTask(
  page: Page,
  request: APIRequestContext,
  card: Omit<StubCardInput, "status" | "title">,
): Promise<TestAccount> {
  const account = await existingAccount(request);
  const board = await addBoard(request, account, "Launch", [
    { status: "CREATED", title: "Plan the launch", ...card },
  ]);
  const id = board.columns.flatMap(({ cards }) => cards)[0].id;
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}?task=${id}`);
  await expect(form(page)).toBeVisible();
  return account;
}

/** Opens the editor and waits until it has the focus, at the text's end. */
async function edit(page: Page) {
  await editButton(page).click();
  await expect(editor(page)).toBeFocused();
}

const lastPatch = async (request: APIRequestContext, account: TestAccount) =>
  (await patchesInStub(request, account)).at(-1);

test.describe("the task's text", () => {
  test("is formatted from the keyboard and saved alone", async ({
    page,
    request,
  }) => {
    const account = await openTask(page, request, { content: "<p>Old</p>" });
    await expect(readView(page)).toHaveText("Old");
    await expect(save(page)).toBeDisabled();

    await edit(page);
    // Opened, not changed: nothing to save.
    await expect(save(page)).toBeDisabled();
    await page.keyboard.press("Enter");
    // Alt+F10 goes to the toolbar; Enter presses Bold, and the text has the
    // focus again.
    await page.keyboard.press("Alt+F10");
    await expect(
      toolbar(page).getByRole("button", { name: "Bold" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor(page)).toBeFocused();
    await expect(
      toolbar(page).getByRole("button", { name: "Bold" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.type("bold");
    await page.keyboard.press(`${mod}+b`);
    await page.keyboard.press("Enter");
    // Arrows move along the toolbar: Bold, Italic, Heading, Bulleted list.
    await page.keyboard.press("Alt+F10");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(
      toolbar(page).getByRole("button", { name: "Bulleted list" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    // The text takes the focus back on the next frame (Tiptap's focus).
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("item");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();

    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    // Only the text, and no plain description to fold.
    expect(await lastPatch(request, account)).toEqual({
      content:
        "<p>Old</p><p><strong>bold</strong></p><ul><li><p>item</p></li></ul>",
    });
    // Back to the read view, which shows what is saved.
    await expect(editor(page)).toBeHidden();
    await expect(readView(page).locator("strong")).toHaveText("bold");
    await expect(readView(page).locator("ul > li")).toHaveText("item");
  });

  test("folds the old plain description into the text", async ({
    page,
    request,
  }) => {
    const account = await openTask(page, request, {
      description: "Line one\nLine <two>",
      content: "<p>Rich</p>",
    });
    await edit(page);
    await expect(
      form(page).getByText(
        "The old plain description is joined to the text when you save it.",
      ),
    ).toBeVisible();
    await page.keyboard.type(" more");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await lastPatch(request, account)).toEqual({
      content: "<p>Line one</p><p>Line &lt;two&gt;</p><p>Rich more</p>",
      description: null,
    });
    await expect(readView(page).locator("p")).toHaveText([
      "Line one",
      "Line <two>",
      "Rich more",
    ]);
  });

  test("saves an emptied text as null", async ({ page, request }) => {
    const account = await openTask(page, request, {
      content: "<p>Remove me</p>",
    });
    await edit(page);
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press("Backspace");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await lastPatch(request, account)).toEqual({ content: null });
    await expect(readView(page)).toHaveText("No description.");
  });

  test("saves an old Quill text without its images", async ({
    page,
    request,
  }) => {
    const ui = '<span class="ql-ui" contenteditable="false"></span>';
    const account = await openTask(page, request, {
      content: `<p>Før<img src="data:image/png;base64,iVBORw0KGgo=">etter</p><ol><li data-list="bullet">${ui}Punkt</li><li data-list="bullet" class="ql-indent-1">${ui}Under</li></ol><p><a href="javascript:alert(1)">farlig</a></p>`,
    });
    await expect(
      form(page).getByText(
        "1 image in the text is not shown: the app no longer shows images.",
      ),
    ).toBeVisible();
    await edit(page);
    await expect(
      form(page).getByText("1 image in the text is removed when you save it."),
    ).toBeVisible();
    await page.keyboard.type(".");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    const patch = (await lastPatch(request, account)) as { content: string };
    expect(patch.content).toBe(
      "<p>Føretter</p><ul><li><p>Punkt</p><ul><li><p>Under</p></li></ul></li></ul><p>farlig.</p>",
    );
  });

  test("links only to web and mail addresses", async ({ page, request }) => {
    const account = await openTask(page, request, { content: "<p>Docs</p>" });
    await edit(page);
    await page.keyboard.press(`${mod}+a`);
    await toolbar(page).getByRole("button", { name: "Link" }).click();
    const address = page.getByRole("textbox", { name: "Link address" });
    await address.fill("javascript:alert(1)");
    await address.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "Use a web address (https:// or http://) or mailto:.",
    );
    await address.fill("https://example.com/docs");
    await address.press("Enter");
    await expect(editor(page)).toBeFocused();
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    const patch = (await lastPatch(request, account)) as { content: string };
    expect(patch.content).toContain('href="https://example.com/docs"');
    await expect(
      readView(page).getByRole("link", { name: "Docs" }),
    ).toHaveAttribute("href", "https://example.com/docs");
  });

  test("keeps the toolbar one Tab stop after the link popover", async ({
    page,
    request,
  }) => {
    await openTask(page, request, { content: "<p>Docs</p>" });
    await edit(page);
    const link = toolbar(page).getByRole("button", { name: "Link" });
    const address = page.getByRole("textbox", { name: "Link address" });
    // Exactly one button is in the Tab order, and Shift+Tab from the text
    // reaches it.
    const tabStopIsLink = async () => {
      await expect(
        toolbar(page).locator('button[tabindex="0"]'),
      ).toHaveAccessibleName("Link");
      await page.keyboard.press("Shift+Tab");
      await expect(link).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(editor(page)).toBeFocused();
    };

    // Select the word, go to Link along the toolbar, and apply an address.
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Alt+F10");
    await page.keyboard.press("End");
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(address).toBeFocused();
    await address.fill("https://example.com/docs");
    await address.press("Enter");
    await expect(editor(page)).toBeFocused();
    await tabStopIsLink();

    // Opened again and closed with Escape: the panel stays, nothing changes.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(address).toHaveValue("https://example.com/docs");
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeFocused();
    await expect(prompt(page)).toBeHidden();
    await tabStopIsLink();

    // Opened again, and the link removed from the popover's own button.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(address).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Remove link" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor(page)).toBeFocused();
    await expect(editor(page).getByRole("link")).toHaveCount(0);
    await tabStopIsLink();
  });

  test("keeps the text when the API refuses its size or the task is busy", async ({
    page,
    request,
  }) => {
    const account = await openTask(page, request, { content: "<p>Keep</p>" });
    await edit(page);
    await page.keyboard.type(" this");

    await inStub(request, account, { tooLargePatches: 1 });
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "The changes are too large to save. Shorten the description; your text is still here.",
    );
    await expect(editor(page)).toHaveText("Keep this");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();

    await inStub(request, account, { busyPatches: 2 });
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "The task is being changed somewhere else. Nothing was saved; try again.",
    );
    await expect(editor(page)).toHaveText("Keep this");

    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    // The 413 is refused before the body is read, as the API does: not
    // recorded. Then the busy patch and its one retry, then the save.
    expect(await patchesInStub(request, account)).toEqual([
      { content: "<p>Keep this</p>" },
      { content: "<p>Keep this</p>" },
      { content: "<p>Keep this</p>" },
    ]);
  });

  test("says a text over the API's length is too long, and sends nothing", async ({
    page,
    request,
  }) => {
    // 99 990 characters of words, as a long text has, with no space at the
    // end: one unbroken word of that length takes the browser seconds to
    // lay out, and the test's own opening of the editor timed out on CI.
    const words = `${"word ".repeat(19_997)}word!`;
    expect(words).toHaveLength(99_990);
    const account = await openTask(page, request, {
      content: `<p>${words}</p>`,
    });
    await edit(page);
    await page.keyboard.type("more");
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "The description is too long to save, counting its formatting: at most 100,000 characters. Your text is still here.",
    );
    expect(await patchesInStub(request, account)).toEqual([]);
  });

  test("counts an edited text as unsaved when the panel closes", async ({
    page,
    request,
  }) => {
    await openTask(page, request, { content: "<p>Draft</p>" });
    await edit(page);
    await page.keyboard.type(" edited");
    await page.keyboard.press("Escape");
    await expect(prompt(page)).toHaveAccessibleName("Discard your changes?");
    await prompt(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(editor(page)).toHaveText("Draft edited");
  });

  test("leaves the text out of a save of other fields", async ({
    page,
    request,
  }) => {
    const account = await openTask(page, request, {
      description: "Plain",
      content: "<p>Rich</p>",
    });
    // Open, unchanged: the title alone is saved, and the old fields stay.
    await edit(page);
    await form(page).getByRole("textbox", { name: "Title" }).fill("Renamed");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await lastPatch(request, account)).toEqual({ title: "Renamed" });
  });

  test("turns a heading of any level back into a paragraph", async ({
    page,
    request,
  }) => {
    // The old app wrote h1 and h3 too; the button writes h2.
    const account = await openTask(page, request, { content: "<h1>Big</h1>" });
    await edit(page);
    const heading = toolbar(page).getByRole("button", { name: "Heading" });
    await expect(heading).toHaveAttribute("aria-pressed", "true");
    await heading.click();
    await expect(heading).toHaveAttribute("aria-pressed", "false");
    await expect(editor(page).locator("p")).toHaveText("Big");
    await heading.click();
    await expect(editor(page).locator("h2")).toHaveText("Big");
    await heading.click();
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await lastPatch(request, account)).toEqual({
      content: "<p>Big</p>",
    });
  });

  test("cannot edit a plain description longer than the API takes", async ({
    page,
    request,
  }) => {
    // Words, not one unbroken word: see the test above.
    const description = `${"word ".repeat(20_000)}x`;
    expect(description).toHaveLength(100_001);
    await openTask(page, request, { description });
    await expect(
      form(page).getByText("The text is too long to edit here."),
    ).toBeVisible();
    await expect(editButton(page)).toHaveCount(0);
  });

  test("cannot edit a text the panel does not show", async ({
    page,
    request,
  }) => {
    await openTask(page, request, {
      content: "<b>".repeat(120) + "deep",
    });
    await expect(
      form(page).getByText("The text is built in a way the app cannot show."),
    ).toBeVisible();
    await expect(editButton(page)).toHaveCount(0);
  });
});
