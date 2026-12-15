import { expect, type Page, test } from "@playwright/test";

import { addDays, dueState, todayIn } from "../src/lib/date/calendar";
import {
  addBoard,
  existingAccount,
  signIn,
  type TestAccount,
  zoneInStub,
} from "./support/account";

// The user's time zone (APP-6), against the stub API: "today", overdue and
// this week are counted in the user's zone, which is the browser's (AUTO) or
// the one they picked (MANUAL). Kiritimati (UTC+14) and Pago Pago (UTC-11)
// are 25 hours apart, so they never have the same day: a test that pairs them
// shows the zone at any hour.

const kiritimati = "Pacific/Kiritimati";
const pagoPago = "Pacific/Pago_Pago";

const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

type Days = { now: string; before: string; after: string };

/** A board with a card due on the zone's today, one the day before, one after. */
async function openBoard(
  page: Page,
  zone: string,
  before?: (account: TestAccount) => Promise<unknown>,
) {
  const today = todayIn(zone);
  const days: Days = {
    now: today,
    before: addDays(today, -1),
    after: addDays(today, 1),
  };
  const account = await existingAccount(page.request);
  const board = await addBoard(page.request, account, "Zones", [
    { status: "CREATED", title: "Due now", dueDate: days.now },
    { status: "CREATED", title: "Due before", dueDate: days.before },
    { status: "CREATED", title: "Due after", dueDate: days.after },
  ]);
  await before?.(account);
  await signIn(page, account);
  await page.goto(`/en/boards/${board.id}`);
  return { account, board, days };
}

const spoken = {
  overdue: /Overdue, due/,
  today: /Due today/,
  thisWeek: /Due (?!today)/,
  later: /Due (?!today)/,
} as const;

/**
 * The board shows the zone's today: each card's badge and the header's counts,
 * for the cards' days (by default the zone's own: today, before, after).
 */
async function expectDayOf(page: Page, zone: string, days?: Days) {
  const today = todayIn(zone);
  const { now, before, after } = days ?? {
    now: today,
    before: addDays(today, -1),
    after: addDays(today, 1),
  };
  const states = [now, before, after].map((day) => dueState(day, today));
  const titles = ["Due now", "Due before", "Due after"];
  for (const [index, title] of titles.entries()) {
    await expect(card(page, title)).toContainText(spoken[states[index]!]);
  }
  const overdue = states.filter((state) => state === "overdue").length;
  const week = states.filter(
    (state) => state === "today" || state === "thisWeek",
  ).length;
  // The header names no count of 0.
  if (overdue > 0) {
    await expect(
      page.getByText(`${overdue} overdue`, { exact: true }),
    ).toBeVisible();
  } else {
    await expect(page.getByText(/^\d+ overdue$/)).toHaveCount(0);
  }
  if (week > 0) {
    await expect(
      page.getByText(`${week} due this week`, { exact: true }),
    ).toBeVisible();
  }
}

for (const timezoneId of [
  "Europe/Oslo",
  "America/New_York",
  "UTC",
  kiritimati,
  pagoPago,
]) {
  test.describe(`With the browser in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("the board counts today in the browser's zone, and tells the API", async ({
      page,
    }) => {
      const { account } = await openBoard(page, timezoneId);
      await expectDayOf(page, timezoneId);
      await expect
        .poll(async () => (await zoneInStub(page.request, account)).reports)
        .toContainEqual({ timeZone: timezoneId });
    });
  });
}

test.describe("A zone the user picked", () => {
  test.use({ timezoneId: pagoPago });

  test("wins over the browser's", async ({ page }) => {
    await openBoard(page, kiritimati, (account) =>
      zoneInStub(page.request, account, { picked: kiritimati }),
    );
    await expectDayOf(page, kiritimati);
    // Also in the search.
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("Due now");
    await expect(
      page.getByRole("option", { name: /Due now/ }).first(),
    ).toContainText("Today");
  });

  test("is followed when it changes elsewhere, at the next page load", async ({
    page,
  }) => {
    const { account, days } = await openBoard(page, pagoPago);
    await expectDayOf(page, pagoPago);
    // Picked in the old app, say.
    await zoneInStub(page.request, account, { picked: kiritimati });
    await page.reload();
    await expectDayOf(page, kiritimati, days);
  });
});

test.describe("A browser zone the API does not know", () => {
  test.use({ timezoneId: kiritimati });

  test("is still the zone in AUTO, not the API's", async ({ page }) => {
    const { account } = await openBoard(page, kiritimati, (account) =>
      zoneInStub(page.request, account, {
        unknown: [kiritimati],
        browser: pagoPago,
      }),
    );
    // The report's 400 is followed by a read of the zone in use: AUTO, so the
    // browser's zone, which the app knows, stays.
    await expect
      .poll(async () => (await zoneInStub(page.request, account)).reads)
      .toBeGreaterThan(0);
    await page.waitForLoadState("networkidle");
    await expectDayOf(page, kiritimati);
    await page.reload();
    await expectDayOf(page, kiritimati);
  });

  test("gives way to a zone the user picked", async ({ page }) => {
    await openBoard(page, pagoPago, (account) =>
      zoneInStub(page.request, account, {
        unknown: [kiritimati],
        picked: pagoPago,
      }),
    );
    await expectDayOf(page, pagoPago);
    await page.reload();
    await expectDayOf(page, pagoPago);
  });

  test("keeps the day of a board opened straight after sign-in", async ({
    page,
  }) => {
    // A deep link: signed out, the board's address leads to the sign-in page
    // and back. Sign-in deletes the saved zone, so the board is the first
    // page that counts a day, before the report has landed.
    const today = todayIn(kiritimati);
    const days: Days = {
      now: today,
      before: addDays(today, -1),
      after: addDays(today, 1),
    };
    const account = await existingAccount(page.request);
    const board = await addBoard(page.request, account, "Zones", [
      { status: "CREATED", title: "Due now", dueDate: days.now },
      { status: "CREATED", title: "Due before", dueDate: days.before },
      { status: "CREATED", title: "Due after", dueDate: days.after },
    ]);
    await zoneInStub(page.request, account, {
      unknown: [kiritimati],
      browser: pagoPago,
    });
    await page.goto(`/en/boards/${board.id}`);
    await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
    await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
    await page
      .getByRole("textbox", { name: "Password" })
      .fill(account.password);
    const reported = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/en/time-zone" &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expectDayOf(page, kiritimati, days);
    // The report lands (400, then the read) and the page does not change day.
    expect((await reported).status()).toBe(200);
    await page.waitForLoadState("networkidle");
    await expectDayOf(page, kiritimati, days);
  });
});

test.describe("The browser's report", () => {
  test.use({ timezoneId: kiritimati });

  test("is sent once per page load, not on a move inside the app", async ({
    page,
  }) => {
    const { account, board } = await openBoard(page, kiritimati);
    // The board's own report, as a page load sends it.
    const reported = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/en/time-zone" &&
        response.status() === 200,
    );
    await page.reload();
    await reported;
    await expectDayOf(page, kiritimati);
    await page.waitForLoadState("networkidle");
    const { reports } = await zoneInStub(page.request, account);
    // Every report the page sends from here on.
    const sent: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/en/time-zone") {
        sent.push(request.method());
      }
    });
    // Into the panel and out, and to the home page and back, in the app.
    await card(page, "Due now").click();
    await expect(page).toHaveURL(/\?task=/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL("/en");
    await page.getByRole("link", { name: "Zones", exact: true }).click();
    await expect(page).toHaveURL(`/en/boards/${board.id}`);
    await expectDayOf(page, kiritimati);
    await page.waitForLoadState("networkidle");
    expect(sent).toEqual([]);
    expect((await zoneInStub(page.request, account)).reports).toHaveLength(
      reports.length,
    );

    await page.reload();
    await expect
      .poll(async () => (await zoneInStub(page.request, account)).reports)
      .toHaveLength(reports.length + 1);
  });

  test("a page rendered without the browser's zone is loaded again, once", async ({
    page,
    context,
  }) => {
    const { account, board } = await openBoard(page, kiritimati);
    await expectDayOf(page, kiritimati);
    // As for a session from before the app knew zones: no zone cookies, and
    // the API's zone another day than the browser's. A render without the
    // browser's zone shows Pago Pago's day; only the second load is right.
    // (The saved zone is `__Host-tb_zone` in the production build.)
    await context.clearCookies({ name: /^(__Host-)?tb_zone(_browser)?$/ });
    expect(
      (await context.cookies()).filter(({ name }) => name.includes("tb_zone")),
    ).toEqual([]);
    await zoneInStub(page.request, account, { browser: pagoPago });
    const documents: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents.push(request.url());
    });
    await page.goto(`/en/boards/${board.id}`);
    await expectDayOf(page, kiritimati);
    expect(documents).toHaveLength(2);
    expect(
      (await context.cookies()).find(({ name }) => name === "tb_zone_browser")
        ?.value,
    ).toBe(encodeURIComponent(kiritimati));

    // With the cookie, no second load.
    documents.length = 0;
    await page.goto(`/en/boards/${board.id}`);
    await expectDayOf(page, kiritimati);
    expect(documents).toHaveLength(1);
  });
});

test.describe("A browser without session storage", () => {
  test.use({ timezoneId: kiritimati });

  test("is not loaded again, and the report renders the right day", async ({
    page,
    context,
  }) => {
    const { account, board } = await openBoard(page, kiritimati);
    await expectDayOf(page, kiritimati);
    await context.clearCookies({ name: /^(__Host-)?tb_zone(_browser)?$/ });
    await zoneInStub(page.request, account, { browser: pagoPago });
    // Storage blocked: the script before paint cannot guard a second load.
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    });
    const documents: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents.push(request.url());
    });
    await page.goto(`/en/boards/${board.id}`);
    // Rendered for Pago Pago's day; the report's refresh brings Kiritimati's.
    await expectDayOf(page, kiritimati);
    expect(documents).toHaveLength(1);
  });
});

test.describe("A computer that moves", () => {
  test.use({ timezoneId: kiritimati });

  test("reports again when the tab comes back in another zone", async ({
    page,
  }) => {
    const { account, days } = await openBoard(page, kiritimati);
    await expectDayOf(page, kiritimati);
    // The computer moved while the tab was in the background: the browser now
    // says another zone. (The day on the page comes from the server, which
    // only learns the zone from the browser.)
    await page.evaluate((zone) => {
      const own = Intl.DateTimeFormat.prototype.resolvedOptions;
      Intl.DateTimeFormat.prototype.resolvedOptions = function () {
        return { ...own.call(this), timeZone: zone };
      };
      document.dispatchEvent(new Event("visibilitychange"));
    }, pagoPago);
    await expectDayOf(page, pagoPago, days);
    expect((await zoneInStub(page.request, account)).reports).toContainEqual({
      timeZone: pagoPago,
    });
  });
});
