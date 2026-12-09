import { expect, type Page, test } from "@playwright/test";

import {
  addBoard,
  existingAccount,
  inStub,
  signIn,
  type TestAccount,
} from "./support/account";
import { stubURL } from "./support/addresses";

const lane = (page: Page, name: string) => page.getByRole("region", { name });
/** The titles of a lane's cards, top first. */
const titles = (page: Page, name: string) =>
  lane(page, name).getByRole("heading", { level: 3 });
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

/**
 * Picks the card up from the keyboard, and waits until the drag listens for
 * the arrow keys, as a person would.
 */
async function pickUp(page: Page, title: string) {
  await card(page, title).focus();
  await page.keyboard.press("Space");
  await expect(card(page, title)).toHaveAttribute("aria-pressed", "true");
  // The drag's key listener is added in a timeout of its own once the card is
  // held: one more timeout in the page comes after it.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
}

/** Moves the held card one step, and waits until it has been said where. */
async function step(page: Page, key: string, said: string) {
  await page.keyboard.press(key);
  await expect(live(page)).toContainText(said);
}

const live = (page: Page) => page.locator("[role=status][aria-live]").last();

/** Waits for the move to reach the server and the board to come back. */
async function dropped(page: Page, drop: () => Promise<void>) {
  const answer = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.request().headers()["next-action"] !== undefined,
  );
  await drop();
  await answer;
}

async function openBoard(page: Page, account: TestAccount, id: number) {
  await signIn(page, account);
  await page.goto(`/en/boards/${id}`);
  await expect(lane(page, "Created")).toBeVisible();
}

const cards = [
  { status: "CREATED", title: "Alpha" },
  { status: "CREATED", title: "Bravo" },
  { status: "CREATED", title: "Charlie" },
  { status: "IN_PROGRESS", title: "Delta" },
];

test.describe("Moving a card", () => {
  test("within its lane with the keyboard, and it stays there", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Keys", cards);
    await openBoard(page, account, board.id);

    await pickUp(page, "Charlie");
    await step(page, "ArrowUp", "Charlie is now in Created, place 2 of 3.");
    await step(page, "ArrowUp", "Charlie is now in Created, place 1 of 3.");
    await dropped(page, () => page.keyboard.press("Space"));
    await expect(titles(page, "Created")).toHaveText([
      "Charlie",
      "Alpha",
      "Bravo",
    ]);

    await page.reload();
    await expect(titles(page, "Created")).toHaveText([
      "Charlie",
      "Alpha",
      "Bravo",
    ]);
  });

  test("to another lane with the keyboard, and it stays there", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Keys", cards);
    await openBoard(page, account, board.id);

    await pickUp(page, "Alpha");
    await step(
      page,
      "ArrowRight",
      "Alpha is now in In progress, place 1 of 2.",
    );
    await dropped(page, () => page.keyboard.press("Space"));
    await expect(titles(page, "Created")).toHaveText(["Bravo", "Charlie"]);
    const order = ["Alpha", "Delta"];
    await expect(titles(page, "In progress")).toHaveText(order);
    // The lane's count is read from the server's board.
    await expect(lane(page, "In progress")).toContainText("2 tasks");

    await page.reload();
    await expect(titles(page, "In progress")).toHaveText(order);
    await expect(titles(page, "Created")).toHaveText(["Bravo", "Charlie"]);
  });

  test("to an empty lane with the mouse", async ({ page, request }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Mouse", cards);
    await openBoard(page, account, board.id);

    const from = await card(page, "Bravo").boundingBox();
    const to = await lane(page, "Pending").boundingBox();
    await page.mouse.move(from!.x + 20, from!.y + 20);
    await page.mouse.down();
    await page.mouse.move(from!.x + 30, from!.y + 30, { steps: 4 });
    await page.mouse.move(to!.x + to!.width / 2, to!.y + 120, { steps: 12 });
    await dropped(page, () => page.mouse.up());
    await expect(titles(page, "Pending")).toHaveText(["Bravo"]);

    await page.reload();
    await expect(titles(page, "Pending")).toHaveText(["Bravo"]);
    await expect(titles(page, "Created")).toHaveText(["Alpha", "Charlie"]);
  });

  test("within its lane with the mouse, onto the lower half of the last card", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Mouse", cards);
    await openBoard(page, account, board.id);

    const from = (await card(page, "Alpha").boundingBox())!;
    const onto = (await card(page, "Charlie").boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 20, { steps: 4 });
    await page.mouse.move(onto.x + 20, onto.y + onto.height * 0.9, {
      steps: 12,
    });
    await dropped(page, () => page.mouse.up());
    await expect(titles(page, "Created")).toHaveText([
      "Bravo",
      "Charlie",
      "Alpha",
    ]);

    await page.reload();
    await expect(titles(page, "Created")).toHaveText([
      "Bravo",
      "Charlie",
      "Alpha",
    ]);
  });

  test("that was moved elsewhere first says so and shows the board as it is", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Changed", cards);
    await openBoard(page, account, board.id);
    // A move made elsewhere: the page's version is no longer the board's.
    const bump = await request.post(`${stubURL}/stub/board/bump`, {
      data: { email: account.email, boardId: board.id },
    });
    expect(bump.status()).toBe(200);

    await pickUp(page, "Alpha");
    await step(page, "ArrowRight", "Alpha is now in In progress");
    await dropped(page, () => page.keyboard.press("Space"));

    const changed = page.getByText("The board was changed somewhere else");
    await expect(changed).toBeVisible();
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);

    // With the board's version now, the next move goes through.
    await pickUp(page, "Alpha");
    await step(page, "ArrowRight", "Alpha is now in In progress");
    await dropped(page, () => page.keyboard.press("Space"));
    await expect(titles(page, "Created")).toHaveText(["Bravo", "Charlie"]);
    await expect(changed).toBeHidden();
  });

  test("when the API is away puts the card back and says so", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Away", cards);
    await openBoard(page, account, board.id);
    await inStub(request, account, { away: true });

    await pickUp(page, "Alpha");
    await step(page, "ArrowRight", "Alpha is now in In progress");
    await dropped(page, () => page.keyboard.press("Space"));

    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "The card could not be moved" }),
    ).toBeVisible();
    // Back in its lane, and still where the keyboard is.
    await expect(card(page, "Alpha")).toBeFocused();
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
    await inStub(request, account, { away: false });
  });

  test("when the browser is offline puts the card back and says so", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Offline", cards);
    await openBoard(page, account, board.id);

    await pickUp(page, "Alpha");
    await step(
      page,
      "ArrowRight",
      "Alpha is now in In progress, place 1 of 2.",
    );
    // The action itself cannot be sent: the board stays, with an alert.
    await page.context().setOffline(true);
    await page.keyboard.press("Space");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "The card could not be moved" }),
    ).toBeVisible();
    await expect(titles(page, "Created")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
    await page.context().setOffline(false);
  });

  test("is told to a screen reader in Norwegian under /nb", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Norsk", cards);
    await signIn(page, account);
    await page.goto(`/nb/boards/${board.id}`);

    const alpha = page.getByRole("button", { name: "Alpha", exact: true });
    await expect(alpha).toHaveAttribute(
      "aria-roledescription",
      "flyttbart kort",
    );
    await pickUp(page, "Alpha");
    await expect(live(page)).toContainText(
      "Alpha er plukket opp. Det er i Opprettet, plass 1 av 3.",
    );
    await step(page, "ArrowDown", "Alpha er nå i Opprettet, plass 2 av 3.");
    await step(page, "Escape", "Flyttingen av Alpha ble avbrutt.");
    await expect(titles(page, "Opprettet")).toHaveText([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });
});
