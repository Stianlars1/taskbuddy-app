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
  type StubBoardAnswer,
  type StubCardInput,
  type TestAccount,
} from "./support/account";

// Editing in the task panel (APP-2), against the stub API. The date tests run
// in three browser time zones: a day picked is the day saved, wherever the
// browser is (phase 4's done-check).

const panel = (page: Page) =>
  page.getByRole("dialog", { includeHidden: false });
const form = (page: Page) => page.locator("[data-task-form]");
const save = (page: Page) => form(page).getByRole("button", { name: "Save" });
const prompt = (page: Page) => page.getByRole("alertdialog");

function idOf(board: StubBoardAnswer, title: string): number {
  const found = board.columns
    .flatMap(({ cards }) => cards)
    .find((one) => one.title === title);
  if (!found) throw new Error(`No card "${title}".`);
  return found.id;
}

/** Signs in and opens the task in the panel, straight from the address. */
async function openTask(
  page: Page,
  request: APIRequestContext,
  card: StubCardInput,
): Promise<{ account: TestAccount; board: StubBoardAnswer; id: number }> {
  const account = await existingAccount(request);
  const board = await addBoard(request, account, "Launch", [
    card,
    { status: "IN_PROGRESS", title: "Another task" },
  ]);
  const id = idOf(board, card.title);
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}?task=${id}`);
  await expect(form(page)).toBeVisible();
  return { account, board, id };
}

const patchesOf = patchesInStub;

/**
 * Picks `name` in the menu that is open, and waits until the menu is gone: a
 * menu still fading out is the top layer and takes the next Escape itself.
 */
async function pick(page: Page, name: string) {
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.getByRole("menu")).toBeHidden();
}

/** A day as the panel writes it in English: "Mar 29, 2026". */
function fullDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(Date.UTC(year, month - 1, date));
}

/** The calendar's button for a day: "Sunday, March 29th, 2026". */
function dayButton(page: Page, day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
  }).format(Date.UTC(year, month - 1, 1));
  const suffix =
    date % 10 === 1 && date !== 11
      ? "st"
      : date % 10 === 2 && date !== 12
        ? "nd"
        : date % 10 === 3 && date !== 13
          ? "rd"
          : "th";
  return page.getByRole("button", {
    name: new RegExp(`\\b${monthName} ${date}${suffix}, ${year}\\b`),
  });
}

/** The user's today, as the panel's picker has it: the browser's zone's. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(Date.now());
}

for (const timezoneId of ["Europe/Oslo", "America/New_York", "UTC"]) {
  test.describe(`A due date, with the browser in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("is set to the day picked", async ({ page, request }) => {
      const { account, id } = await openTask(page, request, {
        status: "CREATED",
        title: "Plan the launch",
      });
      expect(
        await page.evaluate(
          () => Intl.DateTimeFormat().resolvedOptions().timeZone,
        ),
      ).toBe(timezoneId);
      // The picker opens on the board's month; the 15th is in every month.
      const day = `${todayIn(timezoneId).slice(0, 8)}15`;
      await form(page).getByRole("button", { name: "Add due date" }).click();
      await dayButton(page, day).click();
      await expect(
        form(page).getByRole("button", { name: /^Due date: / }),
      ).toContainText(fullDay(day));
      await expect(form(page).getByText("Unsaved changes")).toBeVisible();
      await save(page).click();
      await expect(form(page).getByText("Saved.")).toBeVisible();
      expect(await patchesOf(request, account)).toEqual([{ dueDate: day }]);

      // Read again from the API: the same day, in the panel and on the card.
      await page.reload();
      await expect(
        form(page).getByRole("button", { name: /^Due date: / }),
      ).toContainText(fullDay(day));
      await page.keyboard.press("Escape");
      await expect(form(page)).toBeHidden();
      const month = fullDay(day).slice(0, 3);
      await expect(page.locator(`[data-card-id="${id}"]`)).toContainText(
        new RegExp(`[Dd]ue (${month} 15\\b|today)`),
      );
    });

    test("is changed across a clock change", async ({ page, request }) => {
      const { account } = await openTask(page, request, {
        status: "CREATED",
        title: "Plan the launch",
        dueDate: "2026-03-10",
      });
      // Summer time starts on 29 March in Oslo, on 8 March in New York.
      for (const day of ["2026-03-29", "2026-03-08"]) {
        await form(page)
          .getByRole("button", { name: /^Due date: / })
          .click();
        await dayButton(page, day).click();
        await save(page).click();
        await expect(form(page).getByText("Saved.")).toBeVisible();
        await expect(
          form(page).getByRole("button", { name: /^Due date: / }),
        ).toContainText(fullDay(day));
      }
      expect(await patchesOf(request, account)).toEqual([
        { dueDate: "2026-03-29" },
        { dueDate: "2026-03-08" },
      ]);
    });

    test("is removed with the clear button", async ({ page, request }) => {
      const { account, board } = await openTask(page, request, {
        status: "CREATED",
        title: "Plan the launch",
        dueDate: "2026-03-29",
      });
      await form(page).getByRole("button", { name: "Remove due date" }).click();
      await expect(
        form(page).getByRole("button", { name: "Add due date" }),
      ).toBeVisible();
      await save(page).click();
      await expect(form(page).getByText("Saved.")).toBeVisible();
      expect(await patchesOf(request, account)).toEqual([{ dueDate: null }]);

      await page.reload();
      await expect(
        form(page).getByRole("button", { name: "Add due date" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(`/en/boards/${board.id}`);
      await expect(
        page.getByRole("button", { name: "Plan the launch", exact: true }),
      ).not.toContainText("Mar");
    });

    test("is not given to a task saved without one", async ({
      page,
      request,
    }) => {
      const { account } = await openTask(page, request, {
        status: "CREATED",
        title: "Plan the launch",
      });
      await form(page)
        .getByRole("textbox", { name: "Title" })
        .fill("Plan the spring launch");
      await save(page).click();
      await expect(form(page).getByText("Saved.")).toBeVisible();
      // No due date in the body at all: absent, not null.
      expect(await patchesOf(request, account)).toEqual([
        { title: "Plan the spring launch" },
      ]);

      await page.reload();
      await expect(panel(page)).toHaveAccessibleName("Plan the spring launch");
      await expect(
        form(page).getByRole("button", { name: "Add due date" }),
      ).toBeVisible();
    });
  });
}

test.describe("Editing a task", () => {
  test("saves priority, assignee and status, and only those", async ({
    page,
    request,
  }) => {
    const { account, board } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
      priority: "LOW",
      assigned: true,
      dueDate: "2026-03-10",
    });
    await expect(save(page)).toBeDisabled();

    await form(page).getByRole("button", { name: "Priority: Low" }).click();
    await pick(page, "High");
    await form(page)
      .getByRole("button", { name: "Assignee: Kari Nordmann" })
      .click();
    await pick(page, "Nobody");
    await form(page).getByRole("button", { name: "Status: Created" }).click();
    await pick(page, "Done");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await patchesOf(request, account)).toEqual([
      { priority: "HIGH", assigneeId: null },
    ]);
    await expect(panel(page).getByText("Launch / Done")).toBeVisible();
    await expect(save(page)).toBeDisabled();

    // The board read again: the card is at the bottom of Done.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    const done = page.getByRole("region", { name: "Done" });
    await expect(
      done.getByRole("button", { name: "Plan the launch", exact: true }),
    ).toBeVisible();

    // And the assignee comes back.
    await page.goto(
      `/en/boards/${board.id}?task=${idOf(board, "Plan the launch")}`,
    );
    await form(page).getByRole("button", { name: "Assignee: Nobody" }).click();
    await pick(page, "Kari Nordmann (you)");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect((await patchesOf(request, account)).at(-1)).toEqual({
      assigneeId: expect.any(Number),
    });
  });

  test("sends a patch once more when the task was busy", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    await inStub(request, account, { busyPatches: 1 });
    await form(page).getByRole("textbox", { name: "Title" }).fill("Busy once");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    expect(await patchesOf(request, account)).toEqual([
      { title: "Busy once" },
      { title: "Busy once" },
    ]);

    // Twice in a row: nothing is saved, the edit stays, the panel says so.
    await inStub(request, account, { busyPatches: 2 });
    await form(page).getByRole("textbox", { name: "Title" }).fill("Busy twice");
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "The task is being changed somewhere else. Nothing was saved; try again.",
    );
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();
    await expect(
      form(page).getByRole("textbox", { name: "Title" }),
    ).toHaveValue("Busy twice");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    await expect(panel(page)).toHaveAccessibleName("Busy twice");
  });

  test("moves the card on a board changed meanwhile", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    // Once: the board is read again and the move made on it.
    await inStub(request, account, { heldMoves: 1 });
    await form(page).getByRole("button", { name: "Status: Created" }).click();
    await pick(page, "In progress");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    await expect(panel(page).getByText("Launch / In progress")).toBeVisible();

    // Twice: the title is saved, the status is not, and the panel says so.
    await inStub(request, account, { heldMoves: 2 });
    await form(page).getByRole("textbox", { name: "Title" }).fill("Renamed");
    await form(page)
      .getByRole("button", { name: "Status: In progress" })
      .click();
    await pick(page, "On hold");
    await save(page).click();
    await expect(form(page).getByRole("alert")).toContainText(
      "The other changes are saved. The status is not",
    );
    await expect(panel(page)).toHaveAccessibleName("Renamed");
    await expect(panel(page).getByText("Launch / In progress")).toBeVisible();
    await expect(
      form(page).getByRole("button", { name: "Status: On hold" }),
    ).toBeVisible();
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();
  });

  test("says only the status is not saved when it was all there was", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    await inStub(request, account, { heldMoves: 2 });
    await form(page).getByRole("button", { name: "Status: Created" }).click();
    await pick(page, "Done");
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "The status is not saved: the board was changed somewhere else. Try again.",
    );
    await expect(
      form(page).getByRole("button", { name: "Status: Done" }),
    ).toBeVisible();
    await expect(form(page).getByText("Unsaved changes")).toBeVisible();
    expect(await patchesOf(request, account)).toEqual([]);
  });

  test("refuses an empty title without asking the API", async ({
    page,
    request,
  }) => {
    const { account } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    await form(page).getByRole("textbox", { name: "Title" }).fill("   ");
    await save(page).click();
    await expect(form(page).getByRole("alert")).toHaveText(
      "Write a title of 1 to 255 characters.",
    );
    await expect(
      form(page).getByRole("textbox", { name: "Title" }),
    ).toBeFocused();
    expect(await patchesOf(request, account)).toEqual([]);
  });
});

test.describe("Unsaved changes", () => {
  test("are asked about on Escape and on the close button", async ({
    page,
    request,
  }) => {
    const { account, board } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    const title = form(page).getByRole("textbox", { name: "Title" });
    await title.fill("Not saved");

    await page.keyboard.press("Escape");
    await expect(prompt(page)).toHaveAccessibleName("Discard your changes?");
    await prompt(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(prompt(page)).toBeHidden();
    await expect(title).toHaveValue("Not saved");

    await form(page).getByRole("button", { name: "Close" }).click();
    await prompt(page).getByRole("button", { name: "Discard" }).click();
    await expect(form(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(
      page.getByRole("button", { name: "Plan the launch", exact: true }),
    ).toBeVisible();
    expect(await patchesOf(request, account)).toEqual([]);
  });

  test("are asked about on Back, which stays on the task", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", [
      { status: "CREATED", title: "Plan the launch" },
    ]);
    const id = idOf(board, "Plan the launch");
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    await page
      .getByRole("button", { name: "Plan the launch", exact: true })
      .click();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    const title = form(page).getByRole("textbox", { name: "Title" });
    await title.fill("Not saved");

    await page.goBack();
    await expect(prompt(page)).toBeVisible();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await prompt(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(title).toHaveValue("Not saved");

    // Again, and this time the changes go: Back ends on the board.
    await page.goBack();
    await prompt(page).getByRole("button", { name: "Discard" }).click();
    await expect(form(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    // And the board's own Back leaves it, as before the panel was opened.
    await page.goBack();
    await expect(page).toHaveURL("/en");
    expect(await patchesOf(request, account)).toEqual([]);
  });

  test("asked about on Back are not asked again on the next task", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", [
      { status: "CREATED", title: "Plan the launch" },
    ]);
    const id = idOf(board, "Plan the launch");
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    const card = page.getByRole("button", {
      name: "Plan the launch",
      exact: true,
    });
    await card.click();
    await expect(page).toHaveURL(`/en/boards/${board.id}?task=${id}`);
    await form(page).getByRole("textbox", { name: "Title" }).fill("Not saved");
    await page.goBack();
    await expect(prompt(page)).toBeVisible();
    // Back once more, past the question: the board, with nothing asked.
    await page.goBack();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(form(page)).toBeHidden();
    await expect(prompt(page)).toBeHidden();

    await card.click();
    await expect(form(page)).toBeVisible();
    await expect(
      form(page).getByRole("textbox", { name: "Title" }),
    ).toHaveValue("Plan the launch");
    await expect(prompt(page)).toBeHidden();
    expect(await patchesOf(request, account)).toEqual([]);
  });

  test("are not there after a save: Back closes at once", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const board = await addBoard(request, account, "Launch", [
      { status: "CREATED", title: "Plan the launch" },
    ]);
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    await page
      .getByRole("button", { name: "Plan the launch", exact: true })
      .click();
    await form(page).getByRole("textbox", { name: "Title" }).fill("Saved now");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    await page.goBack();
    await expect(form(page)).toBeHidden();
    await expect(prompt(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expect(
      page.getByRole("button", { name: "Saved now", exact: true }),
    ).toBeVisible();
  });

  test("are dropped by Cancel without asking", async ({ page, request }) => {
    const { account, board } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    await form(page).getByRole("textbox", { name: "Title" }).fill("Not saved");
    await form(page).getByRole("button", { name: "Cancel" }).click();
    await expect(prompt(page)).toBeHidden();
    await expect(form(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    expect(await patchesOf(request, account)).toEqual([]);
  });

  test("are not there after a save: closing does not ask", async ({
    page,
    request,
  }) => {
    const { board } = await openTask(page, request, {
      status: "CREATED",
      title: "Plan the launch",
    });
    await form(page).getByRole("textbox", { name: "Title" }).fill("Saved now");
    await save(page).click();
    await expect(form(page).getByText("Saved.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(prompt(page)).toBeHidden();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
  });
});
