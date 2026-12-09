import { expect, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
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
    // Enter on an empty field makes nothing.
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await expect(created.getByRole("article")).toHaveCount(0);

    await page.keyboard.type("Lag tilbud");
    await page.keyboard.press("Enter");
    await expect(created.getByRole("article")).toHaveText([/^Lag tilbud/]);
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
      "The title cannot contain tabs, line breaks or other control characters.",
    );
    await expect(field).toHaveValue("Tab\there");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(done.getByRole("article")).toHaveCount(0);
  });
});
