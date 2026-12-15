import { expect, type Page, test } from "@playwright/test";

import { boardToday } from "../src/lib/board/time-zone";
import {
  addBoard,
  existingAccount,
  signIn,
  type StubCardInput,
} from "./support/account";

// The board's filter (APP-4), against the stub API: the cards are filtered in
// the browser, and the filter is in the address.

const lane = (page: Page, name: string) => page.getByRole("region", { name });
/** The titles of a lane's cards, top first. */
const titles = (page: Page, name: string) =>
  lane(page, name).getByRole("heading", { level: 3 });
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });
const filterBar = (page: Page) =>
  page.getByRole("group", { name: "Filter the board" });
const count = (page: Page) => page.locator("[data-filter-count]");
const live = (page: Page) => page.locator("[role=status][aria-live]").last();

/** Today as the app counts it: in the browser's zone (playwright.config.ts). */
const today = boardToday("Europe/Oslo");

const cards: StubCardInput[] = [
  {
    status: "CREATED",
    title: "Alpha",
    priority: "HIGH",
    tags: ["Design"],
    dueDate: "2020-01-06",
    assigned: true,
  },
  { status: "CREATED", title: "Bravo", priority: "LOW" },
  { status: "CREATED", title: "Charlie", priority: "HIGH", tags: ["Kunde"] },
  { status: "CREATED", title: "Delta", tags: ["a,b"] },
  {
    status: "IN_PROGRESS",
    title: "Echo",
    priority: "HIGH",
    tags: ["Design", "Kunde"],
    dueDate: today,
  },
  {
    status: "IN_PROGRESS",
    title: "Foxtrot",
    priority: "MEDIUM",
    dueDate: "2099-01-01",
  },
  // Done: never overdue, whatever its date.
  {
    status: "COMPLETED",
    title: "Golf",
    priority: "HIGH",
    dueDate: "2020-01-02",
  },
];

async function openBoard(page: Page, query = "") {
  const account = await existingAccount(page.request);
  const board = await addBoard(page.request, account, "Filters", cards);
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}${query}`);
  await expect(lane(page, "Created")).toBeVisible();
  return board;
}

/** Ticks or unticks a value in the Filter menu, and closes the menu. */
async function tick(page: Page, name: string) {
  await filterBar(page)
    .getByRole("button", { name: /^Filter/ })
    .click();
  await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
}

/** The address's query as a sorted list of `key=value`, without `task`. */
async function query(page: Page) {
  const params = new URL(page.url()).searchParams;
  return [...params].map(([key, value]) => `${key}=${value}`);
}

test.describe("The board's filter", () => {
  test("by priority and tag from the menu, kept on reload, taken back by Back", async ({
    page,
  }) => {
    await openBoard(page);
    await expect(count(page)).toBeEmpty();

    await tick(page, "High");
    await expect(page).toHaveURL(/\?priority=high$/);
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
    await expect(titles(page, "In progress")).toHaveText(["Echo"]);
    await expect(titles(page, "Done")).toHaveText(["Golf"]);
    await expect(count(page)).toHaveText("Showing 4 of 7 tasks");
    await expect(lane(page, "Pending")).toContainText(
      "No tasks here match the filter.",
    );

    await page.reload();
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
    await expect(count(page)).toHaveText("Showing 4 of 7 tasks");

    await tick(page, "Design");
    expect(await query(page)).toEqual(["tag=Design", "priority=high"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha"]);
    await expect(titles(page, "In progress")).toHaveText(["Echo"]);
    await expect(titles(page, "Done")).toHaveCount(0);

    await page.goBack();
    expect(await query(page)).toEqual(["priority=high"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
    await page.goBack();
    expect(await query(page)).toEqual([]);
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
      "Delta",
    ]);
    await expect(count(page)).toBeEmpty();
  });

  test("by due date, assignee and a tag with a comma, from the address", async ({
    page,
  }) => {
    const board = await openBoard(page, "?due=overdue&due=week");
    // Golf is done: not overdue. Echo is due today: this week.
    await expect(titles(page, "Created")).toHaveText(["Alpha"]);
    await expect(titles(page, "In progress")).toHaveText(["Echo"]);
    await expect(titles(page, "Done")).toHaveCount(0);
    await expect(filterBar(page).locator("[data-filter-chip]")).toHaveText([
      "Overdue",
      "Due this week",
    ]);

    await page.goto(`/en/boards/${board.id}?due=none`);
    await expect(titles(page, "Created")).toHaveText([
      "Bravo",
      "Charlie",
      "Delta",
    ]);
    await expect(titles(page, "In progress")).toHaveCount(0);

    await page.goto(`/en/boards/${board.id}?assignee=none&priority=high`);
    await expect(titles(page, "Created")).toHaveText(["Charlie"]);

    await page.goto(`/en/boards/${board.id}?tag=a%2Cb`);
    await expect(titles(page, "Created")).toHaveText(["Delta"]);
    await expect(count(page)).toHaveText("Showing 1 of 7 tasks");
  });

  test("by due date and assignee from the menu, with their chips", async ({
    page,
  }) => {
    await openBoard(page);
    await tick(page, "Due this week");
    await tick(page, "Overdue");
    expect(await query(page)).toEqual(["due=overdue", "due=week"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha"]);
    await expect(titles(page, "In progress")).toHaveText(["Echo"]);

    await tick(page, "Unassigned");
    expect(await query(page)).toEqual([
      "due=overdue",
      "due=week",
      "assignee=none",
    ]);
    // Alpha is assigned: only Echo is left.
    await expect(titles(page, "Created")).toHaveCount(0);
    await expect(titles(page, "In progress")).toHaveText(["Echo"]);
    await expect(filterBar(page).locator("[data-filter-chip]")).toHaveText([
      "Overdue",
      "Due this week",
      "Assignee: Unassigned",
    ]);
    await expect(
      filterBar(page).getByRole("button", { name: "Filter, 3 filters on" }),
    ).toBeVisible();
  });

  test("a chip takes its filter off, Clear takes them all", async ({
    page,
  }) => {
    await openBoard(page, "?priority=high&tag=Design");
    await expect(titles(page, "Created")).toHaveText(["Alpha"]);
    await filterBar(page)
      .getByRole("button", { name: "Remove the filter Design" })
      .click();
    expect(await query(page)).toEqual(["priority=high"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);

    await filterBar(page)
      .getByRole("button", { name: "Clear filters" })
      .click();
    expect(await query(page)).toEqual([]);
    await expect(titles(page, "Created")).toHaveCount(4);
    await expect(
      filterBar(page).getByRole("button", { name: "Clear filters" }),
    ).toBeHidden();
  });

  test("the panel opens over a filtered board, and closing keeps the filter", async ({
    page,
  }) => {
    await openBoard(page, "?priority=high");
    await card(page, "Charlie").click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Charlie",
    );
    expect(await query(page)).toEqual(
      expect.arrayContaining([
        "priority=high",
        expect.stringMatching(/^task=/),
      ]),
    );
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    expect(await query(page)).toEqual(["priority=high"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
  });
});

test.describe("Moving a card while filtered", () => {
  /** Picks the card up from the keyboard, as board-move.spec.ts does. */
  async function pickUp(page: Page, title: string) {
    await card(page, title).focus();
    await page.keyboard.press("Space");
    await expect(card(page, title)).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  }

  /**
   * Moves the held Echo left into Created. The drag's arrow keys count the
   * card's own lane as "to the left" of the card (the lane's edge is left of
   * the card's), so the first ArrowLeft only moves it onto its own lane,
   * silently (dnd-kit's sortableKeyboardCoordinates; the same without a
   * filter). The second reaches Created, the first lane: nothing is left of it.
   */
  async function toCreated(page: Page) {
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(live(page)).toContainText("Echo is now in Created");
  }

  /** Moves the held Echo up or down in Created to `place` of 3. */
  async function toPlace(page: Page, place: number) {
    for (;;) {
      const said = (await live(page).textContent()) ?? "";
      const now = Number(/place (\d) of 3/.exec(said)?.[1]);
      expect(now).toBeGreaterThan(0);
      if (now === place) return;
      const next = now < place ? now + 1 : now - 1;
      await page.keyboard.press(now < place ? "ArrowDown" : "ArrowUp");
      await expect(live(page)).toContainText(`place ${next} of 3`);
    }
  }

  async function drop(page: Page) {
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.request().headers()["next-action"] !== undefined,
    );
    await page.keyboard.press("Space");
    await answer;
  }

  test("lands before the shown card it was dropped on, hidden cards kept", async ({
    page,
  }) => {
    const board = await openBoard(page, "?priority=high");
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
    await pickUp(page, "Echo");
    await toCreated(page);
    // Between Alpha and Charlie, as the filtered lane shows it.
    await toPlace(page, 2);
    await expect(live(page)).toContainText(
      "Echo is now in Created, place 2 of 3.",
    );
    await drop(page);
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Echo",
      "Charlie",
    ]);

    // In the whole column: before Charlie, Bravo and Delta where they were.
    await page.goto(`/en/boards/${board.id}`);
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Echo",
      "Charlie",
      "Delta",
    ]);
  });

  test("below the last shown card lands right after it", async ({ page }) => {
    const board = await openBoard(page, "?priority=high");
    await pickUp(page, "Echo");
    await toCreated(page);
    await toPlace(page, 3);
    await expect(live(page)).toContainText(
      "Echo is now in Created, place 3 of 3.",
    );
    await drop(page);
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Charlie",
      "Echo",
    ]);

    await page.goto(`/en/boards/${board.id}`);
    // After Charlie, before the hidden Delta.
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
      "Echo",
      "Delta",
    ]);
  });
});
