import { expect, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
  newAccount,
  signIn,
  type StubCardInput,
} from "./support/account";

const pages = (page: Page) => page.getByRole("navigation", { name: "Pages" });
const lanes = (page: Page) => page.getByRole("region");

const launch: StubCardInput[] = [
  {
    status: "IN_PROGRESS",
    title: "New front page with a product video",
    priority: "HIGH",
    // Long past: overdue whatever day the test runs.
    dueDate: "2020-01-06",
    tags: ["Design"],
    commentCount: 2,
    attachmentCount: 1,
  },
  { status: "CREATED", title: "Write the press release" },
  { status: "COMPLETED", title: "Buy the domain", dueDate: "2020-01-02" },
  // Not on show: no lane.
  { status: "CANCELLED", title: "Print flyers" },
];

test.describe("Home", () => {
  test("lists the user's boards and opens one", async ({ page, request }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", launch);
    await signIn(page, account);

    await expect(
      page.getByRole("heading", { level: 1, name: "Hello, Kari" }),
    ).toBeVisible();
    // The cancelled card is not counted.
    await expect(page.getByText("2 boards and 3 tasks.")).toBeVisible();
    const boards = page.getByRole("region", { name: "Your boards" });
    await expect(boards.getByRole("link")).toHaveText([
      /^Default\s*DefaultNo tasks$/,
      /^Launch\s*3 tasks$/,
    ]);
    await expect(
      pages(page).getByRole("link", { name: "Home" }),
    ).toHaveAttribute("aria-current", "page");

    await expect(
      pages(page).getByRole("list", { name: "Boards" }).getByRole("link"),
    ).toHaveText([/Default/, /Launch/]);

    await boards.getByRole("link", { name: /Launch/ }).click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Launch" }),
    ).toBeVisible();
    await expect(
      pages(page).getByRole("link", { name: "Launch" }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("counts the cards on show, here, in the sidebar and on the board", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", [
      ...launch,
      { status: "DELETED", title: "Hire a mascot" },
    ]);
    await signIn(page, account);
    const sidebarBoards = pages(page)
      .getByRole("list", { name: "Boards" })
      .getByRole("link");

    // Five cards, one cancelled and one deleted: three on show.
    await expect(page.getByText("2 boards and 3 tasks.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Your boards" }).getByRole("link"),
    ).toHaveText([/No tasks$/, /^Launch\s*3 tasks$/]);
    await expect(sidebarBoards).toHaveText([/^Default\s*0$/, /^Launch\s*3$/]);

    // The board's own count, from its lanes, says the same.
    await sidebarBoards.filter({ hasText: "Launch" }).click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(
      page.getByText("3 tasks", { exact: true }).filter({ visible: true }),
    ).toBeVisible();

    const created = lanes(page).filter({
      has: page.getByRole("heading", { level: 2, name: "Created" }),
    });
    await created.getByRole("button", { name: "Add task to Created" }).click();
    await created
      .getByRole("textbox", { name: "Title of a new task in Created" })
      .fill("Book the photographer");
    await created.getByRole("button", { name: "Add", exact: true }).click();
    await expect(
      page.getByText("4 tasks", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(sidebarBoards).toHaveText([/^Default\s*0$/, /^Launch\s*4$/]);

    await pages(page).getByRole("link", { name: "Home" }).click();
    await expect(page.getByText("2 boards and 4 tasks.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Your boards" }).getByRole("link"),
    ).toHaveText([/No tasks$/, /^Launch\s*4 tasks$/]);
  });

  test("says so when there are no boards to show", async ({
    page,
    request,
  }) => {
    // The stub, like the API, makes a Default board on sign-up, except for
    // this first word.
    await signIn(page, await existingAccount(request, newAccount("boardless")));
    await expect(page.getByText("0 boards and 0 tasks.")).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Your boards" })
        .getByText("No boards yet."),
    ).toBeVisible();
    await expect(pages(page).getByText("No boards yet.")).toBeVisible();
  });
});

test.describe("A board", () => {
  test("shows five lanes in order, with the cards in them", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", launch);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);

    await expect(page.getByText("3 tasks", { exact: true })).toBeVisible();
    await expect(page.getByText("1 overdue")).toBeVisible();
    await expect(lanes(page).getByRole("heading", { level: 2 })).toHaveText([
      "Created",
      "In progress",
      "Pending",
      "On hold",
      "Done",
    ]);

    const progress = page.getByRole("region", { name: "In progress" });
    const card = progress.getByRole("article", {
      name: "New front page with a product video",
    });
    await expect(card).toBeVisible();
    await expect(card.getByRole("list", { name: "Tags" })).toHaveText("Design");
    await expect(card.getByText("Overdue, due Jan 6, 2020")).toBeAttached();
    await expect(
      card.getByRole("img", { name: "Priority: High" }),
    ).toBeVisible();
    await expect(card.getByText("2 comments")).toBeAttached();
    await expect(card.getByText("1 attachment")).toBeAttached();

    // A done card is not late.
    const done = page.getByRole("region", { name: "Done" });
    await expect(done.getByText("Due Jan 2, 2020")).toBeAttached();
    await expect(
      page
        .getByRole("region", { name: "Pending" })
        .getByText("Nothing is waiting."),
    ).toBeVisible();
    await expect(page.getByText("Print flyers")).toHaveCount(0);
  });

  test("at 375 px scrolls its lanes, not the page, sideways", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    // A name that does not break by itself.
    const board = await addBoard(
      request,
      account,
      "Wolfeschlegelsteinhausenbergerdorffwelchevoralternwarengewissenhaft",
      launch,
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    await expect(page.getByRole("region", { name: "Done" })).toBeAttached();
    const widths = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      window: document.documentElement.clientWidth,
    }));
    expect(widths.page).toBe(widths.window);
    // The name breaks rather than being cut off at the edge.
    const title = await page
      .getByRole("heading", { level: 1 })
      .evaluate((h1) => h1.getBoundingClientRect().right);
    expect(title).toBeLessThanOrEqual(widths.window);
  });

  test("is in Norwegian under /nb", async ({ page, request }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Lansering", launch);
    await signIn(page, account);
    await page.goto(`/nb/boards/${board.id}`);

    await expect(lanes(page).getByRole("heading", { level: 2 })).toHaveText([
      "Opprettet",
      "Under arbeid",
      "Venter",
      "På vent",
      "Ferdig",
    ]);
    await expect(page.getByText("Forfalt, frist 6. jan. 2020")).toBeAttached();
    await expect(page.getByText("3 oppgaver", { exact: true })).toBeVisible();
  });

  for (const [what, path] of [
    ["an id that does not exist", "/en/boards/999999"],
    ["an id that cannot be one", "/en/boards/abc"],
  ] as const) {
    test(`is not found for ${what}`, async ({ page, request }) => {
      await signIn(page, await existingAccount(request));
      await page.goto(path);
      await expect(
        page.getByRole("heading", { level: 1, name: "Page not found" }),
      ).toBeVisible();
    });
  }

  test("of another user is not found", async ({ page, request }) => {
    const other = await existingAccount(request);
    const theirs = await addBoard(request, other, "Theirs", launch);
    await signIn(page, await existingAccount(request, newAccount()));
    await page.goto(`/en/boards/${theirs.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Page not found" }),
    ).toBeVisible();
    await expect(page.getByText("New front page")).toHaveCount(0);
  });
});
