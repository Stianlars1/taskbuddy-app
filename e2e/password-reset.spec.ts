import { expect, type Page, test } from "@playwright/test";

import {
  existingAccount,
  newAccount,
  resetInStub,
  resetToken,
  signIn,
} from "./support/account";
import { baseURL } from "./support/addresses";

// Forgot password and the page of the link in the reset mail, against the stub
// API (stub-api.mts: `answerPasswordReset`), which keeps the mails' tokens as
// a mail catcher would.

const field = (page: Page, name: string) =>
  page.getByRole("textbox", { name, exact: true });
// A password field has no role of its own.
const passwordField = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });
const main = (page: Page) => page.getByRole("main");
const heading = (page: Page) => main(page).getByRole("heading", { level: 1 });

const sessionCookie = /tb_(access|refresh)$/;
const resetCookie = "__Host-tb_reset";

async function cookieNames(page: Page): Promise<string[]> {
  return (await page.context().cookies()).map(({ name }) => name);
}

const sentTitle = "Check your e-mail.";
const sentText =
  "If there is an account, we have sent a link. It works for 24 hours. If you can't find it, look in your spam folder.";
const linkFails = "This link doesn't work";

async function askForLink(page: Page, email: string) {
  await page.goto("/en/forgot-password");
  await field(page, "E-mail").fill(email);
  await page.getByRole("button", { name: "Send link", exact: true }).click();
}

async function choosePassword(page: Page, password: string, repeat = password) {
  await passwordField(page, "New password").fill(password);
  await passwordField(page, "Repeat new password").fill(repeat);
  await page
    .getByRole("button", { name: "Save new password", exact: true })
    .click();
}

test.describe("asking for a reset link", () => {
  test("sign-in leads to it", async ({ page }) => {
    await page.goto("/en/sign-in");
    await main(page)
      .getByRole("link", { name: "Forgot your password?", exact: true })
      .click();
    await expect(page).toHaveURL("/en/forgot-password");
    await expect(heading(page)).toHaveText("Forgot your password?");
  });

  test("answers the same for an address with and without an account", async ({
    page,
    request,
  }) => {
    const known = await existingAccount(request);
    const unknown = newAccount();

    await askForLink(page, known.email);
    const notice = main(page).getByRole("status");
    await expect(notice).toBeFocused();
    await expect(notice).toHaveText(`${sentTitle}${sentText}`);
    const forKnown = await main(page).innerHTML();

    await askForLink(page, unknown.email);
    await expect(notice).toHaveText(`${sentTitle}${sentText}`);
    // The whole page, not only the notice: the address typed is the only
    // difference.
    expect((await main(page).innerHTML()).replaceAll(unknown.email, "x")).toBe(
      forKnown.replaceAll(known.email, "x"),
    );

    expect(await resetInStub(request, known)).toMatchObject({
      requests: 1,
      tokens: [expect.any(String)],
    });
    expect(await resetInStub(request, unknown)).toMatchObject({
      requests: 1,
      tokens: [],
    });
  });

  test("shows a failing API as a failure, not as a sent mail", async ({
    page,
    request,
  }) => {
    const { email } = newAccount("broken");
    await askForLink(page, email);
    const alert = main(page).getByRole("alert");
    await expect(alert).toContainText("We couldn't send the link.");
    await expect(alert).toBeFocused();
    await expect(main(page).getByRole("status")).toHaveCount(0);
    expect((await resetInStub(request, { email })).requests).toBe(0);
  });

  test("checks the address before it is sent", async ({ page, request }) => {
    const account = newAccount();
    await askForLink(page, "not an address");
    await expect(field(page, "E-mail")).toHaveAccessibleDescription(
      "Enter a valid e-mail address, like name@example.com.",
    );
    expect((await resetInStub(request, account)).requests).toBe(0);
  });

  test("works in Norwegian with the keyboard alone", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await page.goto("/nb/sign-in");
    await field(page, "E-post").focus();
    // E-mail, password, the button, then the link.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(
      main(page).getByRole("link", { name: "Glemt passordet?" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/nb/forgot-password");

    await field(page, "E-post").focus();
    await page.keyboard.type(account.email);
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Send lenke" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(main(page).getByRole("status")).toBeFocused();
    await expect(main(page).getByRole("status")).toContainText(
      "Hvis det finnes en konto, har vi sendt en lenke.",
    );
    expect((await resetInStub(request, account)).tokens).toHaveLength(1);
  });
});

test.describe("the reset link", () => {
  test("from the mail, without a locale, sets a new password", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await askForLink(page, account.email);
    await expect(main(page).getByRole("status")).toBeVisible();
    const [token] = (await resetInStub(request, account)).tokens;

    // Every answer whose address holds the token tells the browser to send no
    // Referer; the page's own sends none to another host.
    const policies = new Map<string, string | undefined>();
    page.on("response", (answer) => {
      if (answer.request().resourceType() === "document") {
        policies.set(answer.url(), answer.headers()["referrer-policy"]);
      }
    });
    await page.goto(`/reset-password?token=${token}`);
    // The token is gone from the address, the history and the page.
    await expect(page).toHaveURL("/en/reset-password");
    expect(Object.fromEntries(policies)).toEqual({
      [`${baseURL}/reset-password?token=${token}`]: "no-referrer",
      [`${baseURL}/en/reset-password?token=${token}`]: "no-referrer",
      [`${baseURL}/en/reset-password`]: "same-origin",
    });
    expect(await page.content()).not.toContain(token);
    const kept = (await page.context().cookies()).find(
      ({ name }) => name === resetCookie,
    );
    expect(kept).toMatchObject({
      value: token,
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      // A session cookie: it goes when the browser closes.
      expires: -1,
    });

    await expect(heading(page)).toHaveText("Choose a new password");
    // The rules, before anything is sent.
    await expect(
      passwordField(page, "New password"),
    ).toHaveAccessibleDescription(
      "At least 8 characters, with a letter and a number.",
    );

    const password = "new password 1";
    await choosePassword(page, password);
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
    await expect(main(page).getByRole("status")).toHaveText(
      "Your password is changed.Sign in with the new one. You are signed out on all devices.",
    );
    expect(await cookieNames(page)).not.toContain(resetCookie);

    // Nobody is signed in by it: the new password is what signs in.
    expect(
      (await cookieNames(page)).filter((name) => sessionCookie.test(name)),
    ).toEqual([]);
    await signIn(page, { email: account.email, password });
  });

  test("works with the keyboard alone, and after a reload", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const token = await resetToken(request, account);
    await page.goto(`/en/reset-password?token=${token}`);
    await page.reload();
    await expect(heading(page)).toHaveText("Choose a new password");

    await passwordField(page, "New password").focus();
    await page.keyboard.type("a much newer 2");
    await page.keyboard.press("Tab");
    await expect(passwordField(page, "Repeat new password")).toBeFocused();
    await page.keyboard.type("a much newer 2");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Save new password" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
  });

  test("checks the rules and the repeat before anything is sent", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const token = await resetToken(request, account);
    await page.goto(`/en/reset-password?token=${token}`);

    await choosePassword(page, "short1", "other");
    await expect(
      passwordField(page, "New password"),
    ).toHaveAccessibleDescription(
      "Too short. Use at least 8 characters, with a letter and a number.",
    );
    await expect(
      passwordField(page, "Repeat new password"),
    ).toHaveAccessibleDescription("The passwords are not the same.");

    await choosePassword(page, "onlyletters");
    await expect(
      passwordField(page, "New password"),
    ).toHaveAccessibleDescription("Use at least one letter and one number.");
    expect((await resetInStub(request, account)).resetAttempts).toBe(0);
  });

  test("says when the password is the one the account has", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const token = await resetToken(request, account);
    await page.goto(`/en/reset-password?token=${token}`);
    await choosePassword(page, account.password);
    await expect(
      passwordField(page, "New password"),
    ).toHaveAccessibleDescription(
      "This is the password you have now. Choose another.",
    );
    await expect(page).toHaveURL("/en/reset-password");
  });

  test("gives one text for a used, an expired, an unknown and a missing link", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);

    // Used.
    const used = await resetToken(request, account);
    await page.goto(`/en/reset-password?token=${used}`);
    await choosePassword(page, "first new 1");
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
    await page.goto(`/en/reset-password?token=${used}`);
    await choosePassword(page, "second new 2");
    await expect(page).toHaveURL("/en/reset-password");
    await expect(heading(page)).toHaveText(linkFails);

    // Expired.
    const expired = await resetToken(request, account);
    await resetInStub(request, account, { expire: true });
    await page.goto(`/en/reset-password?token=${expired}`);
    await choosePassword(page, "third new 3");
    await expect(heading(page)).toHaveText(linkFails);

    // Unknown, not a token at all, and none.
    for (const address of [
      "/en/reset-password?token=00000000-0000-0000-0000-000000000000",
      "/en/reset-password?token=%3Cscript%3E",
      "/en/reset-password?token=a&token=b",
      "/en/reset-password?token=",
      "/en/reset-password",
      "/reset-password",
    ]) {
      await page.goto(address);
      if (address.includes("0000")) await choosePassword(page, "fourth new 4");
      await expect(heading(page), address).toHaveText(linkFails);
      await expect(page).toHaveURL("/en/reset-password");
    }

    // The way to a new one.
    await main(page)
      .getByRole("link", { name: "Send me a new link", exact: true })
      .click();
    await expect(page).toHaveURL("/en/forgot-password");
  });

  test("can be used by someone who is signed in, and signs them out", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await signIn(page, account);
    const token = await resetToken(request, account);

    await page.goto(`/en/reset-password?token=${token}`);
    await expect(page).toHaveURL("/en/reset-password");
    await expect(heading(page)).toHaveText("Choose a new password");
    await choosePassword(page, "signed in new 5");
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
    await expect(main(page).getByRole("status")).toContainText(
      "Your password is changed.",
    );
    expect(
      (await cookieNames(page)).filter((name) => sessionCookie.test(name)),
    ).toEqual([]);
  });

  test("shows a failing API as a failure and keeps the link", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    const token = await resetToken(request, account);
    await resetInStub(request, account, { resetFails: true });
    await page.goto(`/en/reset-password?token=${token}`);
    await choosePassword(page, "fails now 6");
    const alert = main(page).getByRole("alert");
    await expect(alert).toContainText("We couldn't save your password.");
    await expect(alert).toBeFocused();
    expect(await cookieNames(page)).toContain(resetCookie);

    await resetInStub(request, account, { resetFails: false });
    await choosePassword(page, "works now 7");
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
  });

  test("works without JavaScript", async ({ browser, request }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const account = await existingAccount(request);
    const token = await resetToken(request, account);
    await page.goto(`/reset-password?token=${token}`);
    await expect(page).toHaveURL("/en/reset-password");
    await choosePassword(page, "no script 8");
    await expect(page).toHaveURL("/en/sign-in?notice=password-reset");
    await context.close();
  });
});
