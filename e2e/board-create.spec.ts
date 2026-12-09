import { expect, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
  inStub,
  signIn,
  type StubCardInput,
} from "./support/account";

const lane = (page: Page, name: string) => page.getByRole("region", { name });
const card = (page: Page, title: string) =>
  page.getByRole("article", { name: title });

const cards: StubCardInput[] = [
  {
    status: "IN_PROGRESS",
    title: "Write the press release",
    checklist: { done: 2, total: 5 },
    assigned: true,
  },
  { status: "IN_PROGRESS", title: "Buy the domain" },
];

test.describe("A card", () => {
  test("shows its checklist's count and who it is assigned to", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    const assigned = card(page, "Write the press release");
    await expect(assigned.getByText("2/5", { exact: true })).toBeVisible();
    await expect(assigned.getByText("Checklist: 2 of 5 done")).toBeAttached();
    // Kari Nordmann, the board's owner.
    await expect(assigned.getByText("KN", { exact: true })).toBeVisible();
    await expect(
      assigned.getByText("Assigned to Kari Nordmann"),
    ).toBeAttached();
    await expect(assigned.getByTitle("Kari Nordmann")).toBeVisible();

    // 0 of 0 is no checklist, and nobody is shown for an unassigned card.
    const plain = card(page, "Buy the domain");
    await expect(plain.getByText(/\d\/\d/)).toHaveCount(0);
    await expect(plain.getByText(/Checklist/)).toHaveCount(0);
    await expect(plain.getByText(/Assigned/)).toHaveCount(0);
  });
});

test.describe("Adding a task", () => {
  test("puts it at the bottom of the lane, where it stays", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    const progress = lane(page, "In progress");
    await progress
      .getByRole("button", { name: "Add task to In progress" })
      .click();
    const field = progress.getByRole("textbox", {
      name: "Title of a new task in In progress",
    });
    await expect(field).toBeFocused();
    await field.fill("  Book the photographer ");
    await progress.getByRole("button", { name: "Add", exact: true }).click();

    await expect(progress.getByRole("article")).toHaveText([
      /Write the press release/,
      /Buy the domain/,
      /^Book the photographer/,
    ]);
    await expect(progress.getByText("3 tasks")).toBeAttached();
    // The board's count above the lanes, and the lane's.
    await expect(page.getByText("3 tasks", { exact: true })).toHaveCount(2);
    // Open, empty and in focus, for the next one.
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect(
      page.getByText(
        "Book the photographer was added at the bottom of In progress.",
      ),
    ).toBeAttached();

    await page.reload();
    await expect(lane(page, "In progress").getByRole("article")).toHaveText([
      /Write the press release/,
      /Buy the domain/,
      /^Book the photographer/,
    ]);
  });

  test("works from the keyboard alone, and Escape gives the focus back", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/nb/boards/${board.id}`);

    const created = lane(page, "Opprettet");
    const open = created.getByRole("button", {
      name: "Legg til oppgave i Opprettet",
    });
    await open.focus();
    await page.keyboard.press("Enter");
    const field = created.getByRole("textbox", {
      name: "Tittel på ny oppgave i Opprettet",
    });
    await expect(field).toBeFocused();
    // Enter on an empty field asks the server nothing.
    const actions: string[] = [];
    page.on("request", (request) => {
      if (request.headers()["next-action"]) actions.push(request.url());
    });
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();

    await page.keyboard.type("Lag tilbud");
    await page.keyboard.press("Enter");
    await expect(created.getByRole("article")).toHaveText([/^Lag tilbud/]);
    // One request: the empty Enter before it sent none.
    expect(actions).toHaveLength(1);
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await page.keyboard.type("Ring trykkeriet");
    await page.keyboard.press("Enter");
    await expect(created.getByRole("article")).toHaveText([
      /^Lag tilbud/,
      /^Ring trykkeriet/,
    ]);

    // A new card is a card like the others: it can be moved from the keyboard.
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(open).toBeFocused();
    const moved = page.getByRole("button", {
      name: "Ring trykkeriet",
      exact: true,
    });
    await moved.focus();
    await page.keyboard.press("Space");
    await expect(moved).toHaveAttribute("aria-pressed", "true");
    // The drag listens for the arrows after a timeout of its own.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("[role=status][aria-live]").last()).toContainText(
      "Ring trykkeriet er nå i Opprettet, plass 1 av 2.",
    );
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.request().headers()["next-action"] !== undefined,
    );
    await page.keyboard.press("Space");
    await answer;
    await expect(created.getByRole("article")).toHaveText([
      /^Ring trykkeriet/,
      /^Lag tilbud/,
    ]);
  });

  test("keeps the title and says why when the title cannot be used", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    const done = lane(page, "Done");
    await done.getByRole("button", { name: "Add task to Done" }).click();
    const field = done.getByRole("textbox");
    // A tab cannot be typed into the field, but it can be pasted.
    await field.fill("Tab\there");
    await page.keyboard.press("Enter");
    await expect(done.getByRole("alert")).toHaveText(
      "The title can be at most 255 characters, without tabs, line breaks, other control characters or broken characters.",
    );
    await expect(field).toHaveValue("Tab\there");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(done.getByRole("article")).toHaveCount(0);
  });

  test("keeps the title when the board was busy, and the next try adds it", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    // The API holds the board for too long once: 409 BOARD_CHANGED.
    await inStub(request, account, { heldCreates: 1 });

    const progress = lane(page, "In progress");
    await progress
      .getByRole("button", { name: "Add task to In progress" })
      .click();
    const field = progress.getByRole("textbox");
    await field.fill("Book the photographer");
    await page.keyboard.press("Enter");
    const busy =
      "The board was busy with another change, so the task was not added. Try again.";
    await expect(
      progress.getByRole("paragraph").filter({ hasText: busy }),
    ).toBeVisible();
    await expect(field).toHaveAccessibleDescription(new RegExp(`^${busy}`));
    // Said without moving the focus, which stays on the title.
    await expect(progress.getByRole("status")).toHaveText(busy);
    await expect(field).toHaveValue("Book the photographer");
    await expect(field).toBeFocused();
    await expect(progress.getByRole("article")).toHaveCount(2);

    await page.keyboard.press("Enter");
    await expect(progress.getByRole("article")).toHaveText([
      /Write the press release/,
      /Buy the domain/,
      /^Book the photographer/,
    ]);
    await expect(progress.getByText(busy)).toHaveCount(0);
  });

  test("says it cannot know when the API does not answer, so no task is made twice", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    const progress = lane(page, "In progress");
    await progress
      .getByRole("button", { name: "Add task to In progress" })
      .click();
    const field = progress.getByRole("textbox");
    await field.fill("Book the photographer");
    await inStub(request, account, { away: true });
    await page.keyboard.press("Enter");
    const unknown =
      "We do not know whether the task was added. Reload the page and look for it before you try again, or change the title.";
    await expect(
      progress.getByRole("paragraph").filter({ hasText: unknown }),
    ).toBeVisible();
    await expect(progress.getByRole("status")).toHaveText(unknown);
    await expect(field).toHaveValue("Book the photographer");
    await expect(field).toBeFocused();
    await inStub(request, account, { away: false });

    // The same title is not sent again: it may be on the board already.
    const actions: string[] = [];
    page.on("request", (request) => {
      if (request.headers()["next-action"]) actions.push(request.url());
    });
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await expect(
      progress.getByRole("paragraph").filter({ hasText: unknown }),
    ).toBeVisible();
    // A changed title is a new task.
    await page.keyboard.type(" at noon");
    await page.keyboard.press("Enter");
    await expect(progress.getByRole("article")).toHaveText([
      /Write the press release/,
      /Buy the domain/,
      /^Book the photographer at noon/,
    ]);
    expect(actions).toHaveLength(1);
  });

  test("says it cannot know when the browser cannot reach the server", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", cards);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    const progress = lane(page, "In progress");
    await progress
      .getByRole("button", { name: "Add task to In progress" })
      .click();
    const field = progress.getByRole("textbox");
    await field.fill("Book the photographer");
    // The action's request fails in the browser, before any answer.
    await page.route("**/*", (route) =>
      route.request().headers()["next-action"]
        ? route.abort("connectionreset")
        : route.fallback(),
    );
    await page.keyboard.press("Enter");
    await expect(
      progress.getByRole("paragraph").filter({
        hasText: "We do not know whether the task was added.",
      }),
    ).toBeVisible();
    await expect(field).toHaveValue("Book the photographer");
    await expect(field).toBeFocused();
  });
});
