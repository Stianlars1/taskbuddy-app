import { expect, type Page, test } from "@playwright/test";

import { stubURL } from "./support/addresses";
import {
  addBoard,
  existingAccount,
  inStub,
  signIn,
  type StubBoardAnswer,
  type TestAccount,
} from "./support/account";

const palette = (page: Page) => page.getByRole("dialog", { name: "Search" });
const searchField = (page: Page) =>
  palette(page).getByRole("combobox", { name: "Search tasks" });
const hit = (page: Page, title: string) =>
  palette(page).getByRole("option", { name: new RegExp(title) });
const status = (page: Page) => palette(page).getByRole("status");

function idOf(board: StubBoardAnswer, title: string): number {
  const found = board.columns
    .flatMap(({ cards }) => cards)
    .find((one) => one.title === title);
  if (!found) throw new Error(`No card "${title}".`);
  return found.id;
}

/** An account with two boards: "Launch" (made first, lower id) and "Cabin". */
async function twoBoards(request: Parameters<typeof existingAccount>[0]) {
  const account = await existingAccount(request);
  const launch = await addBoard(request, account, "Launch", [
    {
      status: "IN_PROGRESS",
      title: "New front page with a product video",
      priority: "HIGH",
      // Long past: overdue whatever day the test runs.
      dueDate: "2020-01-06",
      tags: ["Design", "Website", "Video"],
    },
    { status: "CREATED", title: "Write the press release" },
    { status: "DELETED", title: "Old front page draft" },
  ]);
  const cabin = await addBoard(request, account, "Cabin", [
    {
      status: "PENDING",
      title: "Insurance for the cabin",
      description: "Ask about the front door lock.",
    },
  ]);
  return { account, launch, cabin };
}

/**
 * Waits until the palette's button works. The server sends it before React has
 * it: a click or a key before that is lost. The shortcut's keys are shown by
 * the browser alone, right after.
 */
async function paletteIsReady(page: Page) {
  await expect(
    page.getByRole("banner").locator("[data-slot=kbd]").first(),
  ).toBeVisible();
}

async function openPalette(page: Page) {
  await paletteIsReady(page);
  await page.getByRole("button", { name: "Search tasks" }).click();
  await expect(searchField(page)).toBeFocused();
}

async function search(page: Page, text: string) {
  await searchField(page).fill(text);
}

test.describe("The search palette", () => {
  test("finds tasks on every board and opens one in its panel", async ({
    page,
    request,
  }) => {
    const { account, launch, cabin } = await twoBoards(request);
    await signIn(page, account);
    await page.goto(`/en/boards/${cabin.id}`);
    await openPalette(page);
    await expect(status(page)).toHaveText(
      "Search titles, descriptions and tags on all your boards.",
    );

    await search(page, "front");
    // The title hit first, then the one found by its description; never one
    // in Deleted.
    const options = palette(page).getByRole("option");
    await expect(options.nth(0)).toContainText(
      "New front page with a product video",
    );
    await expect(options.nth(1)).toContainText("Insurance for the cabin");
    await expect(hit(page, "Old front page draft")).toHaveCount(0);
    await expect(status(page)).toHaveText("2 results");

    // The row says where the task is and what it is.
    const front = hit(page, "New front page");
    await expect(front).toContainText("Launch");
    await expect(front).toContainText("In progress");
    await expect(front).toContainText("Overdue, due");
    await expect(
      front.getByRole("img", { name: "Priority: High" }),
    ).toBeVisible();
    await expect(front).toContainText("Design");
    await expect(front).toContainText("1 more tag");
    await expect(front.locator("mark")).toHaveText("front");
    await expect(front).toHaveAttribute("aria-selected", "true");

    // Enter opens the first, on the board it is on.
    await page.keyboard.press("Enter");
    const taskId = idOf(launch, "New front page with a product video");
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${taskId}`);
    await expect(
      page.getByRole("dialog", { name: "New front page with a product video" }),
    ).toBeVisible();
    await expect(palette(page)).toHaveCount(0);
  });

  test("opens with Cmd/Ctrl+K, closes with Escape, and leaves text fields alone", async ({
    page,
    request,
  }) => {
    const { account, launch } = await twoBoards(request);
    await signIn(page, account);
    await page.goto(`/en/boards/${launch.id}`);

    await paletteIsReady(page);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(searchField(page)).toBeFocused();
    // The palette's own key closes it again from its field.
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette(page)).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+k");
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);

    // A click on the button and Escape give the focus back to the button.
    const button = page.getByRole("button", { name: "Search tasks" });
    await button.click();
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();

    // In a text field the key is the field's.
    await page.getByRole("button", { name: "Add task to Created" }).click();
    const title = page.getByRole("textbox", { name: /new task/i });
    await expect(title).toBeFocused();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette(page)).toHaveCount(0);
  });

  test("says when nothing is found, in Norwegian too", async ({
    page,
    request,
  }) => {
    const { account } = await twoBoards(request);
    await signIn(page, account);
    await openPalette(page);
    await search(page, "zebra");
    await expect(status(page)).toHaveText("No results for “zebra”.");

    await page.goto("/nb");
    await paletteIsReady(page);
    await page.getByRole("button", { name: "Søk etter oppgaver" }).click();
    const field = page
      .getByRole("dialog", { name: "Søk" })
      .getByRole("combobox", { name: "Søk etter oppgaver" });
    await field.fill("zebra");
    await expect(
      page.getByRole("dialog", { name: "Søk" }).getByRole("status"),
    ).toHaveText("Ingen treff på «zebra».");
  });

  test("asks once more when the API is busy, and says so when it stays busy", async ({
    page,
    request,
  }) => {
    const { account } = await twoBoards(request);
    await signIn(page, account);
    await openPalette(page);

    await inStub(request, account, { searchBusy: 1 });
    await search(page, "press");
    await expect(hit(page, "Write the press release")).toBeVisible();

    await inStub(request, account, { searchBusy: 2 });
    await search(page, "cabin");
    await expect(status(page)).toHaveText(
      "Search is busy right now. Try again in a moment.",
    );
    // Both 429s are spent: trying again finds it.
    await palette(page).getByRole("button", { name: "Try again" }).click();
    await expect(hit(page, "Insurance for the cabin")).toBeVisible();
  });

  test("says when the search took too long", async ({ page, request }) => {
    const { account } = await twoBoards(request);
    await signIn(page, account);
    await openPalette(page);
    await inStub(request, account, { searchUnavailable: true });
    await search(page, "press");
    await expect(status(page)).toHaveText(
      "The search took too long and was stopped. Try again, or search for something more specific.",
    );
    await expect(palette(page).getByRole("option")).toHaveCount(0);
  });

  test("shows only the answer to the latest query", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await addBoard(request, account, "Trips", [
      { status: "CREATED", title: "Alpha launch" },
      { status: "CREATED", title: "Alpine hike" },
    ]);
    await signIn(page, account);
    await openPalette(page);
    // "al" finds both, and is still asked when the next query is typed. The API
    // runs one search per user: the next one waits, and none is refused.
    const statuses: number[] = [];
    page.on("response", (response) => {
      if (response.url().endsWith("/en/task-search")) {
        statuses.push(response.status());
      }
    });
    await inStub(request, account, { searchLate: { q: "al", ms: 2_000 } });
    const answered = page.waitForResponse(
      (response) =>
        response.url().endsWith("/en/task-search") &&
        response.request().postDataJSON()?.q === "alpha",
    );
    await search(page, "al");
    // Long enough for "al" to be sent (after the pause for typing).
    await page.waitForRequest(
      (sent) =>
        sent.url().endsWith("/en/task-search") &&
        sent.postDataJSON()?.q === "al",
    );
    await search(page, "alpha");
    await answered;
    await expect(hit(page, "Alpha launch")).toBeVisible();
    await expect(hit(page, "Alpine hike")).toHaveCount(0);
    await expect(status(page)).toHaveText("1 result");
    expect(statuses).toEqual([200, 200]);
  });

  test("keeps the session renewed for a search when it is closed before the answer", async ({
    page,
    context,
    request,
  }) => {
    const { account } = await twoBoards(request);
    await signIn(page, account);
    await openPalette(page);
    await inStub(request, account, { searchLate: { q: "press", ms: 1_000 } });
    // The access token has run out: the search is what renews the session, and
    // the new tokens come with its answer. The refresh token before is spent.
    const tokens = async () =>
      Object.fromEntries(
        (await context.cookies())
          .filter(({ name }) => /tb_(access|refresh)$/.test(name))
          .map(({ name, value }) => [name.replace("__Host-", ""), value]),
      );
    const before = await tokens();
    // No link's page is fetched ahead any more: that would renew it instead.
    await page.waitForLoadState("networkidle");
    await context.clearCookies({ name: "__Host-tb_access" });
    const sent = page.waitForRequest(/\/en\/task-search$/);
    await search(page, "press");
    await sent;
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect
      .poll(async () => Object.keys(await tokens()).sort())
      .toEqual(["tb_access", "tb_refresh"]);
    expect((await tokens()).tb_refresh !== before.tb_refresh).toBe(true);
  });

  test("opens a task on several boards on the board the user is on, else on the first", async ({
    page,
    request,
  }) => {
    const { account, launch, cabin } = await twoBoards(request);
    const taskId = idOf(cabin, "Insurance for the cabin");
    const response = await request.post(`${stubURL}/stub/card/also-on`, {
      data: { email: account.email, cardId: taskId, boardId: launch.id },
    });
    expect(response.status()).toBe(200);
    await signIn(page, account as TestAccount);

    // From the cabin board: stays on it.
    await page.goto(`/en/boards/${cabin.id}`);
    await openPalette(page);
    await search(page, "insurance");
    await expect(hit(page, "Insurance for the cabin")).toContainText("Cabin");
    await hit(page, "Insurance for the cabin").click();
    await expect(page).toHaveURL(`/en/boards/${cabin.id}?task=${taskId}`);

    // From home: the board with the lowest id, Launch.
    await page.goto("/en");
    await openPalette(page);
    await search(page, "insurance");
    await expect(hit(page, "Insurance for the cabin")).toContainText("Launch");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${taskId}`);
  });
});

test.describe("The search palette over the task panel", () => {
  const form = (page: Page) => page.locator("[data-task-form]");
  const question = (page: Page) => page.getByRole("alertdialog");
  const title = (page: Page) =>
    form(page).getByRole("textbox", { name: "Title" });

  /** Opens the press release from its card, with the two boards made. */
  async function openPressRelease(
    page: Page,
    request: Parameters<typeof existingAccount>[0],
  ) {
    const made = await twoBoards(request);
    await signIn(page, made.account);
    await page.goto(`/en/boards/${made.launch.id}`);
    const id = idOf(made.launch, "Write the press release");
    await page.locator(`[data-card-id="${id}"]`).click();
    await expect(page).toHaveURL(`/en/boards/${made.launch.id}?task=${id}`);
    await expect(form(page)).toBeVisible();
    return { ...made, id };
  }

  /** In the panel that is seen; a page that was left is kept, hidden. */
  async function focusIsInPanel(page: Page) {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const panel = document.activeElement?.closest('[role="dialog"]');
          return panel?.checkVisibility() ?? false;
        }),
      )
      .toBe(true);
  }

  /** The key is the field's own in the title, so the focus leaves it first. */
  async function searchFromPanel(page: Page, text: string) {
    await form(page)
      .getByRole("button", { name: /^Priority/ })
      .focus();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(searchField(page)).toBeFocused();
    await search(page, text);
  }

  test("asks before a hit drops unsaved changes, and keeps or drops them", async ({
    page,
    request,
  }) => {
    const { launch, cabin, id } = await openPressRelease(page, request);
    await title(page).fill("Write the press release today");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();

    await searchFromPanel(page, "insurance");
    await expect(hit(page, "Insurance for the cabin")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(question(page)).toBeVisible();
    await expect(palette(page)).toHaveCount(0);
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${id}`);

    // Kept: the same task, with what was typed, and the focus in the panel.
    await question(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(title(page)).toHaveValue("Write the press release today");
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();
    await focusIsInPanel(page);

    // Dropped: the hit, on its own board, and Back is the task as it is saved.
    await searchFromPanel(page, "insurance");
    await hit(page, "Insurance for the cabin").click();
    await question(page).getByRole("button", { name: "Discard" }).click();
    const other = idOf(cabin, "Insurance for the cabin");
    await expect(page).toHaveURL(`/en/boards/${cabin.id}?task=${other}`);
    await expect(title(page)).toHaveValue("Insurance for the cabin");
    await expect(question(page)).toHaveCount(0);

    // The other board's page is kept, hidden, with its panel. The focus goes
    // to the one that is seen when the palette closes over it.
    await searchFromPanel(page, "insurance");
    await hit(page, "Insurance for the cabin").click();
    await expect(palette(page)).toHaveCount(0);
    await focusIsInPanel(page);

    await page.goBack();
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${id}`);
    await expect(title(page)).toHaveValue("Write the press release");
  });

  test("waits while the panel asks about unsaved changes", async ({
    page,
    request,
  }) => {
    const { launch } = await openPressRelease(page, request);
    await title(page).fill("Write the press release today");
    await page.keyboard.press("Escape");
    await expect(question(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette(page)).toHaveCount(0);
    await expect(question(page)).toBeVisible();
    await question(page).getByRole("button", { name: "Discard" }).click();
    await expect(page).toHaveURL(`/en/boards/${launch.id}`);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(searchField(page)).toBeFocused();
  });

  test("opens a hit on the same board, and closing it does not open the one before", async ({
    page,
    request,
  }) => {
    const { launch, id } = await openPressRelease(page, request);
    // A save leaves the panel's extra history entry behind.
    await title(page).fill("Write the press release now");
    await form(page).getByRole("button", { name: "Save" }).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();

    await searchFromPanel(page, "front");
    await expect(hit(page, "New front page")).toBeVisible();
    await page.keyboard.press("Enter");
    const other = idOf(launch, "New front page with a product video");
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${other}`);
    await expect(title(page)).toHaveValue(
      "New front page with a product video",
    );
    await expect(question(page)).toHaveCount(0);

    // Back is the task before it, once, and not the board.
    await page.goBack();
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${id}`);
    await expect(title(page)).toHaveValue("Write the press release now");
    await page.goForward();
    await expect(title(page)).toHaveValue(
      "New front page with a product video",
    );
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`/en/boards/${launch.id}`);
    await expect(form(page)).toHaveCount(0);
  });

  test("keeps the changes when the hit is the task that is open", async ({
    page,
    request,
  }) => {
    const { launch, id } = await openPressRelease(page, request);
    await title(page).fill("Write the press release today");
    await searchFromPanel(page, "press");
    await expect(hit(page, "Write the press release")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(palette(page)).toHaveCount(0);
    await expect(question(page)).toHaveCount(0);
    await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${id}`);
    await expect(title(page)).toHaveValue("Write the press release today");
    // Still unsaved, and still asked about.
    await page.keyboard.press("Escape");
    await expect(question(page)).toBeVisible();
  });

  test("closes a hit opened from Home on its board, and opens it again", async ({
    page,
    request,
  }) => {
    const { launch, id } = await openPressRelease(page, request);
    // The panel opened from its card, and closed with Back; then Home. Next
    // keeps the board's page.
    await page.goBack();
    await expect(form(page)).toBeHidden();
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL("/en");

    for (const round of ["first", "second"]) {
      await openPalette(page);
      await search(page, "press");
      await hit(page, "Write the press release").click();
      await expect(page).toHaveURL(`/en/boards/${launch.id}?task=${id}`);
      await expect(form(page), round).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(`/en/boards/${launch.id}`);
      await expect(form(page)).toBeHidden();
      await page.getByRole("link", { name: "Home" }).click();
      await expect(page).toHaveURL("/en");
    }
  });

  test("gives the focus back to the panel on Escape", async ({
    page,
    request,
  }) => {
    await openPressRelease(page, request);
    await searchFromPanel(page, "press");
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(
      form(page).getByRole("button", { name: /^Priority/ }),
    ).toBeFocused();
    await expect(form(page)).toBeVisible();
  });
});
