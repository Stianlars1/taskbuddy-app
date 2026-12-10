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

async function openPalette(page: Page) {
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
      "The search took too long and was stopped. Try searching for something else.",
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
    // "al" finds both, but answers after the query that follows it.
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
    // Past the late answer: it never replaces the latest one.
    await page.waitForTimeout(2_500);
    await expect(hit(page, "Alpine hike")).toHaveCount(0);
    await expect(status(page)).toHaveText("1 result");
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
