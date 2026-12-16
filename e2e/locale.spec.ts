import { expect, test } from "@playwright/test";

import { existingAccount, signIn } from "./support/account";
import { openUserMenu } from "./support/shell";

// The first page is behind sign-in. Signing in is in English and is remembered,
// and these tests are about a browser the app has not seen before.
test.beforeEach(async ({ page, context, request }) => {
  await signIn(page, await existingAccount(request));
  await context.clearCookies({ name: "NEXT_LOCALE" });
});

test.describe("with a Norwegian browser", () => {
  test.use({ locale: "nb-NO" });

  test("the start page opens in Norwegian", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/nb$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "nb");
    await expect(
      page.getByRole("heading", { level: 2, name: "Tavlene dine" }),
    ).toBeVisible();
    const menu = await openUserMenu(page);
    await expect(menu.getByRole("group", { name: "Språk" })).toBeVisible();
  });
});

test.describe("with an English browser", () => {
  test.use({ locale: "en-US" });

  test("the start page opens in English", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("heading", { level: 2, name: "Your boards" }),
    ).toBeVisible();
  });

  test("a chosen language is used on the next visit", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await openUserMenu(page);
    await page.getByRole("menuitemradio", { name: "Norsk" }).click();
    await expect(page).toHaveURL(/\/nb$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "nb");

    // The browser still asks for English: only the remembered choice says nb.
    await page.goto("/");
    await expect(page).toHaveURL(/\/nb$/);

    // Remembered for about a year, not only for the browser session.
    const cookie = (await context.cookies()).find(
      (candidate) => candidate.name === "NEXT_LOCALE",
    );
    expect(cookie?.value).toBe("nb");
    const days = ((cookie?.expires ?? 0) - Date.now() / 1000) / 86_400;
    expect(days).toBeGreaterThan(300);
  });

  test("a change of language keeps the query, the fragment and the theme", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
    await page.goto("/en?token=abc#part");
    await openUserMenu(page);
    await page.getByRole("menuitemradio", { name: "Norsk" }).click();
    await expect(page).toHaveURL(/\/nb\?token=abc#part$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "nb");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });

  test("an unknown path gets the localized not-found page", async ({
    page,
  }) => {
    const response = await page.goto("/nb/finnes-ikke");
    expect(response?.status()).toBe(404);
    await expect(page.locator("html")).toHaveAttribute("lang", "nb");
    await expect(
      page.getByRole("heading", { name: "Fant ikke siden" }),
    ).toBeVisible();
  });

  test("a path without a locale keeps its query when redirected", async ({
    request,
  }) => {
    // The API's password-reset mail links to /reset-password?token=... The
    // page after it drops the token from the address on purpose
    // (password-reset.spec.ts), so the redirect itself is what is checked.
    const response = await request.get("/reset-password?token=abc", {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers()["location"]).toBe("/en/reset-password?token=abc");
  });
});
