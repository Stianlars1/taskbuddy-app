import { expect, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
  inStub,
  signIn,
  type StubBoardAnswer,
  type StubCardInput,
  type TestAccount,
} from "./support/account";

const ui = '<span class="ql-ui" contenteditable="false"></span>';

const frontPage: StubCardInput = {
  status: "IN_PROGRESS",
  title: "New front page with a product video",
  priority: "MEDIUM",
  // Long past: overdue whatever day the test runs.
  dueDate: "2020-01-06",
  tags: ["Design", "Website"],
  commentCount: 2,
  assigned: true,
  description: "Agreed with the team.\nSecond line.",
  content:
    `<p>Plays <strong>without sound</strong>.</p>` +
    `<ol><li data-list="bullet">${ui}At most 20 seconds</li><li data-list="bullet">${ui}A still image</li></ol>` +
    `<p><img src="/nowhere.png" onerror="window.__xss = 1"></p>` +
    `<script>window.__xss = 2</script>` +
    `<p><a href="javascript:window.__xss = 3">Bad link</a> <a href="https://example.com/">Good link</a></p>`,
  checklistItems: [
    { text: "Script approved", done: true },
    { text: "Studio recording", done: false },
  ],
  attachments: [
    { fileName: "script-v3.pdf", mimeType: "application/pdf", size: 214_000 },
    { fileName: "sketch.png", mimeType: "image/png", size: 1_200_000 },
  ],
};

const cards: StubCardInput[] = [
  frontPage,
  { status: "CREATED", title: "Write the press release" },
];

const panel = (page: Page) => page.getByRole("dialog");
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

function idOf(board: StubBoardAnswer, title: string): number {
  const found = board.columns
    .flatMap(({ cards }) => cards)
    .find((one) => one.title === title);
  if (!found) throw new Error(`No card "${title}".`);
  return found.id;
}

async function openBoard(
  page: Page,
  account: TestAccount,
  board: { id: number },
  query = "",
) {
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}${query}`);
  // An open panel hides the board from the accessibility tree, as a modal does.
  await expect(
    query
      ? page.getByRole("dialog")
      : page.getByRole("region", { name: "Created" }),
  ).toBeVisible();
}

test.describe("The task panel", () => {
  test("opens a card with a click and shows the task", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, frontPage.title);
    // Nothing the stored text holds may ask for anything.
    const asked: string[] = [];
    page.on("request", (one) => asked.push(one.url()));
    await openBoard(page, account, board);

    await card(page, frontPage.title).click();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    const dialog = panel(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName(frontPage.title);
    // The title replaced the placeholder, and took the focus so it is read out.
    await expect(
      dialog.getByRole("heading", { level: 2, name: frontPage.title }),
    ).toBeFocused();
    await expect(dialog.getByText("Launch / In progress")).toBeVisible();

    const props = dialog.locator("dl");
    await expect(props.locator("dt")).toHaveText([
      "Status",
      "Priority",
      "Due date",
      "Tags",
      "Assignee",
    ]);
    await expect(props.locator("dd")).toHaveText([
      "In progress",
      "Medium",
      // With the hint of the clear button beside the date (editing, APP-2).
      "Jan 6, 2020, overdueRemove to save without a due date",
      // The tags, with the button that adds one (editing, APP-4).
      "DesignWebsiteAdd",
      "KNKari Nordmann",
    ]);

    // The plain description first, then the rich text.
    const text = dialog.locator("[data-task-text]");
    await expect(text.locator("p").first()).toHaveText(
      "Agreed with the team.\nSecond line.",
    );
    await expect(text.locator("ul > li")).toHaveText([
      "At most 20 seconds",
      "A still image",
    ]);
    await expect(text.locator("ol, img, script, span")).toHaveCount(0);
    await expect(text.getByText("Bad link")).not.toHaveAttribute("href");
    await expect(text.getByRole("link", { name: "Good link" })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow",
    );
    await expect(
      dialog.getByText("1 image in the text is not shown"),
    ).toBeVisible();
    await text.getByText("Bad link").click();
    expect(
      await page.evaluate(() => (window as { __xss?: number }).__xss),
    ).toBeUndefined();
    expect(asked.filter((url) => url.includes("nowhere"))).toEqual([]);

    const checklist = dialog.locator("section", { hasText: "Checklist" });
    await expect(checklist.locator("h3")).toHaveText(
      "Checklist1 of 21 of 2 done",
    );
    // Each item is a checkbox named by its text (APP-3), ticked when done.
    const boxes = checklist.getByRole("checkbox");
    await expect(boxes).toHaveCount(2);
    await expect(boxes.nth(0)).toHaveAccessibleName("Script approved");
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(1)).toHaveAccessibleName("Studio recording");
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(
      dialog.locator("section", { hasText: "Attachments" }).locator("li"),
    ).toHaveText(["PDFscript-v3.pdf214 kB", "sketch.png1.2 MB"]);
    // Typed in: the title (APP-2) and a new checklist item (APP-3); no link
    // to a file, no comments.
    await expect(dialog.getByRole("textbox")).toHaveCount(2);
    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
      frontPage.title,
    );
    await expect(
      dialog.getByRole("textbox", { name: "New checklist item" }),
    ).toBeVisible();
    await expect(dialog.getByText("Comments")).toHaveCount(0);

    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(card(page, frontPage.title)).toBeFocused();
  });

  test("closes with Back and opens again with Forward", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, frontPage.title);
    await openBoard(page, account, board);

    await card(page, frontPage.title).click();
    // The panel shows at once; the address changes when the server has answered.
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await expect(panel(page)).toHaveAccessibleName(frontPage.title);
    await page.goBack();
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await page.goForward();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await expect(panel(page)).toHaveAccessibleName(frontPage.title);

    // Escape closes it too, and Back then leaves the board.
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await page.goBack();
    await expect(page).toHaveURL("/en");
  });

  test("opens with Enter, while Space still picks the card up", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, "Write the press release");
    await openBoard(page, account, board);

    const press = card(page, "Write the press release");
    await press.focus();
    await page.keyboard.press("Space");
    await expect(press).toHaveAttribute("aria-pressed", "true");
    // Enter drops it where it is: no panel, no move.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.keyboard.press("Enter");
    await expect(press).not.toHaveAttribute("aria-pressed", "true");
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);

    await press.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await expect(panel(page)).toHaveAccessibleName("Write the press release");
    // A task with nothing in it says so.
    await expect(panel(page).locator("dl dd")).toHaveText([
      "Created",
      "None",
      "Add due date",
      "Add a tag",
      "Nobody",
    ]);
    await expect(panel(page).getByText("No description.")).toBeVisible();
    await expect(panel(page).getByText("No checklist items.")).toBeVisible();
    await expect(panel(page).getByText("No attachments.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(press).toBeFocused();
  });

  test("opens from the address, and closing takes the task out of it", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, frontPage.title);
    await openBoard(page, account, board, `?task=${id}`);

    await expect(panel(page)).toHaveAccessibleName(frontPage.title);
    await page.reload();
    await expect(panel(page)).toHaveAccessibleName(frontPage.title);
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    // Replaced, not added: Back leaves the board.
    await page.goBack();
    await expect(page).toHaveURL("/en");
  });

  test("closed before the server has answered, stays on the board", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await openBoard(page, account, board);

    // The server's answer for the panel is held: Next adds the history entry
    // for the task only once it has that answer.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const forPanel = (url: URL, headers: Record<string, string>) =>
      url.searchParams.has("task") && headers.rsc === "1";
    await page.route(
      (url) => url.searchParams.has("task"),
      async (route) => {
        if (
          forPanel(new URL(route.request().url()), route.request().headers())
        ) {
          await held;
        }
        await route.continue();
      },
    );
    const answered = page.waitForResponse((response) =>
      forPanel(new URL(response.url()), response.request().headers()),
    );

    await card(page, frontPage.title).click();
    await expect(panel(page)).toHaveAccessibleName("Loading the task …");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);

    // The answer that comes after does not open it again.
    release();
    await answered;
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve)),
    );
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(card(page, frontPage.title)).toBeVisible();
    // Nothing was added to the history: Back leaves the board.
    await page.goBack();
    await expect(page).toHaveURL("/en");
  });

  test("stays open after a double click on a card", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, frontPage.title);
    await openBoard(page, account, board);

    await card(page, frontPage.title).dblclick();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await expect(panel(page)).toHaveAccessibleName(frontPage.title);
  });

  test("says so in the panel when the task cannot be read", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await openBoard(page, account, board);
    await inStub(request, account, { taskReadFails: true });

    await card(page, frontPage.title).click();
    await expect(panel(page)).toHaveAccessibleName(
      "The task could not be loaded",
    );
    await expect(panel(page).getByRole("alert")).toContainText(
      "Try again in a moment.",
    );
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    // The board is still there.
    await expect(card(page, frontPage.title)).toBeVisible();
  });

  test("does not open a card dragged with the mouse", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await openBoard(page, account, board);

    const from = (await card(page, "Write the press release").boundingBox())!;
    const to = (await page
      .getByRole("region", { name: "Pending" })
      .boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 30, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 12 });
    await page.mouse.up();
    await expect(
      page
        .getByRole("region", { name: "Pending" })
        .getByRole("button", { name: "Write the press release", exact: true }),
    ).toBeVisible();
    await expect(panel(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
  });

  test("says when there is no such task here", async ({ page, request }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const other = await addBoard(request, account, "Other", [
      { status: "CREATED", title: "On the other board" },
    ]);
    const stranger = await existingAccount(request);
    const theirs = await addBoard(request, stranger, "Theirs", [
      { status: "CREATED", title: "Not yours" },
    ]);
    await signIn(page, account);

    for (const value of [
      "999999999",
      "abc",
      "0",
      String(idOf(theirs, "Not yours")),
      String(idOf(other, "On the other board")),
    ]) {
      await page.goto(`/en/boards/${board.id}?task=${value}`);
      await expect(panel(page)).toHaveAccessibleName("Task not found");
      await expect(page.getByText("Not yours")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(panel(page)).toBeHidden();
      await expect(page).toHaveURL(`/en/boards/${board.id}`);
      // The board is still there.
      await expect(card(page, frontPage.title)).toBeVisible();
    }
  });
});

test.describe("The task panel on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("is a drawer from below", async ({ page, request }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    const id = idOf(board, frontPage.title);
    await openBoard(page, account, board);

    await card(page, frontPage.title).tap();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    const dialog = panel(page);
    await expect(dialog).toHaveAccessibleName(frontPage.title);
    // Settled where the design puts it: 40 px from the top, the full width.
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box && [box.x, box.y, box.width, box.height].map(Math.round);
      })
      .toEqual([0, 40, 390, 804]);
    // The status is in the head; the board's name is not.
    await expect(dialog.getByText("Launch / In progress")).toBeHidden();
    await expect(dialog.locator("dl dt")).toHaveText([
      "Status",
      "Priority",
      "Due date",
      "Tags",
      "Assignee",
    ]);
    // The status can be changed on a phone too (APP-2): its row is there.
    await expect(dialog.locator("dl dt").first()).toBeVisible();
    await expect(dialog.locator("[data-status]").first()).toBeVisible();
    // Nothing on the page scrolls sideways.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});
