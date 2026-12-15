import { expect, type Page, test } from "@playwright/test";

import { todayIn } from "../src/lib/date/calendar";
import {
  addBoard,
  existingAccount,
  signIn,
  type TestAccount,
  zoneInStub,
} from "./support/account";
import { openUserMenu } from "./support/shell";

// The Settings page (APP-1): opened from the user menu; the theme, the
// language and the time zone. Kiritimati (UTC+14) and Pago Pago (UTC-11) never
// have the same day, so a card due on one's today shows which zone counts.

const kiritimati = "Pacific/Kiritimati";
const pagoPago = "Pacific/Pago_Pago";

const card = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

/** Which of the two cards is due today: the zone the board counts in. */
async function expectToday(page: Page, zone: "Kiritimati" | "Pago Pago") {
  const other = zone === "Kiritimati" ? "Pago Pago" : "Kiritimati";
  await expect(card(page, `${zone}'s today`)).toContainText(/Due today/);
  await expect(card(page, `${other}'s today`)).not.toContainText(/Due today/);
}

/** An account with a board that has a card due on each zone's today. */
async function accountWithBoard(page: Page) {
  const account = await existingAccount(page.request);
  const board = await addBoard(page.request, account, "Zones", [
    {
      status: "CREATED",
      title: "Kiritimati's today",
      dueDate: todayIn(kiritimati),
    },
    {
      status: "CREATED",
      title: "Pago Pago's today",
      dueDate: todayIn(pagoPago),
    },
  ]);
  return { account, board };
}

/** The documents the page loads from now on: none on a move inside the app. */
function countDocuments(page: Page): string[] {
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  return documents;
}

test.describe("Settings", () => {
  test("opens from the user menu, with a link to each section", async ({
    page,
  }) => {
    await signIn(page, await existingAccount(page.request));
    const menu = await openUserMenu(page);
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page).toHaveURL("/en/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Settings" });
    const sections = [
      ["Profile", "profile"],
      ["Password", "password"],
      ["Appearance", "appearance"],
      ["Language", "language"],
      ["Time zone", "time-zone"],
      ["Tags", "tags"],
      ["Account", "account"],
    ] as const;
    for (const [name, id] of sections) {
      await expect(nav.getByRole("link", { name })).toHaveAttribute(
        "href",
        `#${id}`,
      );
      await expect(
        page
          .getByRole("region", { name })
          .getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    }
    // The sections later changes fill have nothing to press yet.
    for (const name of ["Profile", "Tags"]) {
      await expect(
        page.getByRole("region", { name }).getByRole("button"),
      ).toHaveCount(0);
    }

    await nav.getByRole("link", { name: "Time zone" }).click();
    await expect(page).toHaveURL("/en/settings#time-zone");
    await expect(nav.getByRole("link", { name: "Time zone" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    await page.goto("/nb/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Innstillinger" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Tidssone" }).getByRole("radiogroup"),
    ).toBeVisible();
  });

  test("on a phone, the menu's link closes the sidebar's sheet", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, await existingAccount(page.request));
    const sheet = page.getByRole("dialog", { name: "Menu" });
    await expect(async () => {
      if ((await sheet.count()) === 0) {
        await page.getByRole("button", { name: "Toggle sidebar" }).click();
      }
      await expect(sheet).toHaveAttribute("data-state", "open", {
        timeout: 1000,
      });
    }).toPass();
    const menu = await openUserMenu(page);
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page).toHaveURL("/en/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the theme is the user menu's, chosen with the keyboard too", async ({
    page,
  }) => {
    await signIn(page, await existingAccount(page.request));
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/en/settings");
    const themes = page.getByRole("radiogroup", { name: "Appearance" });
    await themes.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(themes.getByRole("radio", { name: "Dark" })).toBeChecked();

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(themes.getByRole("radio", { name: "Dark" })).toBeChecked();
    const menu = await openUserMenu(page);
    await expect(
      menu.getByRole("menuitemradio", { name: "Dark" }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    // Arrow keys move along the group and choose.
    await themes.getByRole("radio", { name: "Dark" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(themes.getByRole("radio", { name: "System" })).toBeFocused();
    await expect(themes.getByRole("radio", { name: "System" })).toBeChecked();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  });

  test("the language changes the address and the remembered language", async ({
    page,
    context,
  }) => {
    await signIn(page, await existingAccount(page.request));
    await page.goto("/en/settings#language");
    const languages = page.getByRole("radiogroup", { name: "Language" });
    await expect(
      languages.getByRole("radio", { name: /^English/ }),
    ).toBeChecked();
    // Each with today's date in it.
    await expect(
      languages.getByRole("radio", { name: /^Norsk \(bokmål\)/ }),
    ).toContainText(/\d{1,2}\. [a-zæøå]+ \d{4}/);

    await languages.getByRole("radio", { name: /^Norsk \(bokmål\)/ }).click();
    await expect(page).toHaveURL("/nb/settings#language");
    await expect(
      page.getByRole("heading", { level: 1, name: "Innstillinger" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("radiogroup", { name: "Språk" })
        .getByRole("radio", { name: /^Norsk/ }),
    ).toBeChecked();
    expect(
      (await context.cookies()).find(({ name }) => name === "NEXT_LOCALE")
        ?.value,
    ).toBe("nb");
  });
});

test.describe("The time zone in Settings", () => {
  test.use({ timezoneId: pagoPago });

  test("a picked zone is the board's today at once, and Automatic goes back", async ({
    page,
  }) => {
    const { account } = await accountWithBoard(page);
    await signIn(page, account);
    await page.goto("/en/settings#time-zone");
    const zones = page.getByRole("radiogroup", { name: "Time zone" });
    await expect(
      zones.getByRole("radio", { name: /^Automatic/ }),
    ).toBeChecked();
    await expect(
      zones.getByRole("radio", { name: /^Automatic/ }),
    ).toContainText("Pago Pago");

    // "Choose" keeps the zone in use, now picked; the list changes it.
    await zones.getByRole("radio", { name: /^Choose/ }).click();
    await expect(zones.getByRole("radio", { name: /^Choose/ })).toBeChecked();
    const picker = page.getByRole("combobox", { name: /^Time zone/ });
    await expect(picker).toContainText("Pago Pago");
    await picker.click();
    await page
      .getByRole("combobox", { name: "Search for a city or time zone" })
      .fill("kiritimati");
    await page.getByRole("option", { name: /Kiritimati/ }).click();
    await expect(
      page.getByText("Saved. Your days are now counted in Kiritimati time."),
    ).toBeVisible();
    await expect(picker).toContainText("Kiritimati");

    // The board, reached inside the app, counts in the picked zone: no reload,
    // and no notice about the browser's zone, since the user chose this.
    const documents = countDocuments(page);
    await page.getByRole("link", { name: "Zones", exact: true }).click();
    await expectToday(page, "Kiritimati");
    await page.waitForLoadState("networkidle");
    expect(documents).toEqual([]);
    await expect(page.getByRole("region", { name: "Travelling?" })).toHaveCount(
      0,
    );

    // Automatic: the browser's zone again.
    await openUserMenu(page);
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page
      .getByRole("radiogroup", { name: "Time zone" })
      .getByRole("radio", { name: /^Automatic/ })
      .click();
    await expect(
      page.getByText("Saved. Your days are now counted in Pago Pago time."),
    ).toBeVisible();
    await page.getByRole("link", { name: "Zones", exact: true }).click();
    await expectToday(page, "Pago Pago");
    await page.reload();
    await expectToday(page, "Pago Pago");
  });

  test("the keyboard keeps its place while a choice is saved", async ({
    page,
  }) => {
    const { account } = await accountWithBoard(page);
    await signIn(page, account);
    await page.goto("/en/settings#time-zone");
    const zones = page.getByRole("radiogroup", { name: "Time zone" });
    const choose = zones.getByRole("radio", { name: /^Choose/ });
    await expect(
      zones.getByRole("radio", { name: /^Automatic/ }),
    ).toBeChecked();

    // An arrow chooses, and the focus stays on the radio after the save. A
    // key pressed before the section has hydrated does nothing: again.
    await expect(async () => {
      await zones.getByRole("radio", { name: /^Automatic/ }).focus();
      await page.keyboard.press("ArrowDown");
      await expect(choose).toBeChecked({ timeout: 1000 });
    }).toPass();
    // "Choose" starts from the zone in use: the browser's.
    await expect(
      page.getByText("Saved. Your days are now counted in Pago Pago time."),
    ).toBeVisible();
    await expect(choose).toBeChecked();
    await expect(choose).toBeFocused();

    // The list, with the keyboard: the focus comes back to its button.
    const picker = page.getByRole("combobox", { name: /^Time zone/ });
    await page.keyboard.press("Tab");
    await expect(picker).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type("kiritimati");
    await expect(
      page.getByRole("option", { name: /Kiritimati/ }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Saved. Your days are now counted in Kiritimati time."),
    ).toBeVisible();
    await expect(picker).toContainText("Kiritimati");
    await expect(picker).toBeFocused();
  });

  test("Automatic goes back to the browser's zone though the API does not know it", async ({
    page,
  }) => {
    const { account } = await accountWithBoard(page);
    await zoneInStub(page.request, account, {
      picked: kiritimati,
      unknown: [pagoPago],
    });
    await signIn(page, account);
    await page.goto("/en/settings#time-zone");
    await page
      .getByRole("region", { name: "Travelling?" })
      .getByRole("button", { name: "Keep Kiritimati" })
      .click();
    const zones = page.getByRole("radiogroup", { name: "Time zone" });
    const saved = page.getByText(
      "Saved. Your days are now counted in Pago Pago time.",
    );
    // A click before the section has hydrated does nothing: again.
    await expect(async () => {
      await zones.getByRole("radio", { name: /^Automatic/ }).click();
      await expect(saved).toBeVisible({ timeout: 2000 });
    }).toPass();
    await expect(
      zones.getByRole("radio", { name: /^Automatic/ }),
    ).toBeChecked();
    await page.getByRole("link", { name: "Zones", exact: true }).click();
    await expectToday(page, "Pago Pago");
    await page.reload();
    await expectToday(page, "Pago Pago");
  });
});

test.describe("The travel notice", () => {
  test.use({ timezoneId: pagoPago });

  /** Picked Kiritimati, elsewhere; the browser is in Pago Pago. */
  async function travelling(page: Page): Promise<TestAccount> {
    const { account, board } = await accountWithBoard(page);
    await zoneInStub(page.request, account, { picked: kiritimati });
    await signIn(page, account);
    await page.goto(`/en/boards/${board.id}`);
    return account;
  }

  test("offers the browser's zone; keeping the pick is remembered", async ({
    page,
  }) => {
    await travelling(page);
    const notice = page.getByRole("region", { name: "Travelling?" });
    await expect(notice).toContainText(
      "Your device is on Pago Pago time, but your days are counted in Kiritimati time, which you chose.",
    );
    await expectToday(page, "Kiritimati");

    await notice.getByRole("button", { name: "Keep Kiritimati" }).click();
    await expect(notice).toHaveCount(0);
    // The focus was in the notice: it goes to the page, not the body.
    await expect(page.getByRole("main")).toBeFocused();
    await expectToday(page, "Kiritimati");
    // The report answers again after the reload: still not asked.
    const reported = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/en/time-zone",
    );
    await page.reload();
    await reported;
    await page.waitForLoadState("networkidle");
    await expect(notice).toHaveCount(0);
  });

  test("switching counts the days in the browser's zone at once", async ({
    page,
  }) => {
    await travelling(page);
    const notice = page.getByRole("region", { name: "Travelling?" });
    const documents = countDocuments(page);
    await notice.getByRole("button", { name: "Switch to Pago Pago" }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("main")).toBeFocused();
    await expectToday(page, "Pago Pago");
    await page.waitForLoadState("networkidle");
    expect(documents).toEqual([]);

    await page.reload();
    await expectToday(page, "Pago Pago");
    await page.waitForLoadState("networkidle");
    await expect(notice).toHaveCount(0);
  });
});
