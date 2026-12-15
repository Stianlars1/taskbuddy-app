import { randomUUID } from "node:crypto";

import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

import {
  existingAccount,
  sessionInStub,
  signIn,
  type TestAccount,
} from "./support/account";
import { stubURL } from "./support/addresses";
import { signOutItem } from "./support/shell";

// Settings › Passord and Konto (APP-2), and signing out through the API's v2
// sign-out. The stub API keeps a log of what it was asked (`sessionInStub`).

// Made up per run, like the accounts' own passwords (support/account.ts).
const nextPassword = `b2-${randomUUID()}`;

const refreshCookie = "__Host-tb_refresh";

async function sessionCookies(context: BrowserContext) {
  return Object.fromEntries(
    (await context.cookies())
      .filter(({ name }) => /tb_(access|refresh)$/.test(name))
      .map(({ name, value }) => [name, value]),
  );
}

async function refreshTokenIn(context: BrowserContext): Promise<string> {
  const cookie = (await context.cookies()).find(
    ({ name }) => name === refreshCookie,
  );
  expect(cookie).toBeDefined();
  return cookie!.value;
}

/** Whether the API still renews a session with this refresh token. */
async function renews(request: APIRequestContext, refreshToken: string) {
  const answer = await request.post(`${stubURL}/api/auth/refresh`, {
    data: { refreshToken },
  });
  return answer.status() === 200;
}

const signInHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Sign in", exact: true });

async function openSettings(page: Page, account: TestAccount) {
  await signIn(page, account);
  await page.goto("/en/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" }),
  ).toBeVisible();
}

const passwordForm = (page: Page) =>
  page.getByRole("form", { name: "Password" });

test.describe("Signing out from the user menu", () => {
  test("ends the session at the API, without a bearer token, before the cookies go", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await signIn(page, account);
    const current = await refreshTokenIn(context);

    await (await signOutItem(page)).click();
    await expect(page).toHaveURL("/en/sign-in");
    await expect(signInHeading(page)).toBeVisible();
    expect(await sessionCookies(context)).toEqual({});
    expect((await sessionInStub(request, account)).signOuts).toEqual([
      { withAuthorization: false },
    ]);
    // The token can renew nothing more.
    expect(await renews(request, current)).toBe(false);
  });

  test("signs out here also when the API fails to end the session", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await signIn(page, account);
    await sessionInStub(request, account, { signOutFails: true });
    await (await signOutItem(page)).click();
    await expect(page).toHaveURL("/en/sign-in");
    expect(await sessionCookies(context)).toEqual({});
    expect((await sessionInStub(request, account)).signOuts).toHaveLength(1);
  });
});

test.describe("Settings › Password", () => {
  test("shows the rules, and checks them before anything is sent", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    // Server actions are posts with this header: none may go out here.
    const actions: string[] = [];
    page.on("request", (sent) => {
      if (sent.headers()["next-action"]) actions.push(sent.url());
    });
    const form = passwordForm(page);
    await expect(
      page.getByText("At least 8 characters, with a letter and a digit."),
    ).toBeVisible();

    await form.getByRole("button", { name: "Change password" }).click();
    await expect(form.getByLabel("Current password")).toBeFocused();
    await expect(
      form.getByLabel("Current password"),
    ).toHaveAccessibleDescription("Enter the password you have now.");

    await form.getByLabel("Current password").fill(account.password);
    await form.getByLabel("New password", { exact: true }).fill("short1");
    await form.getByLabel("Repeat new password").fill("other");
    await form.getByLabel("Repeat new password").press("Enter");
    const newField = form.getByLabel("New password", { exact: true });
    await expect(newField).toBeFocused();
    await expect(newField).toHaveAttribute("aria-invalid", "true");
    await expect(newField).toHaveAccessibleDescription(
      "Too short. Use at least 8 characters, with a letter and a number.",
    );
    await expect(
      form.getByLabel("Repeat new password"),
    ).toHaveAccessibleDescription("The passwords are not the same.");

    await newField.fill(account.password);
    await form.getByLabel("Repeat new password").fill(account.password);
    await form.getByRole("button", { name: "Change password" }).click();
    await expect(newField).toHaveAccessibleDescription(
      "The new password is the one you have now.",
    );
    expect(actions).toEqual([]);
    expect((await sessionInStub(request, account)).passwordChanges).toBe(0);
  });

  test("says so when the current password is wrong, and changes nothing", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    const before = await sessionCookies(context);
    const form = passwordForm(page);
    await form.getByLabel("Current password").fill("not-the-password-1");
    await form.getByLabel("New password", { exact: true }).fill(nextPassword);
    await form.getByLabel("Repeat new password").fill(nextPassword);
    await form.getByRole("button", { name: "Change password" }).click();

    const current = form.getByLabel("Current password");
    await expect(current).toHaveAccessibleDescription("Wrong password.");
    await expect(current).toBeFocused();
    // What was typed stays, to be corrected.
    await expect(form.getByLabel("Repeat new password")).toHaveValue(
      nextPassword,
    );
    expect((await sessionInStub(request, account)).passwordChanges).toBe(0);
    expect(await sessionCookies(context)).toEqual(before);
  });

  test("changes it, keeps this browser signed in, and the old session renews nothing", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    const oldToken = await refreshTokenIn(context);
    const form = passwordForm(page);
    await form.getByLabel("Current password").fill(account.password);
    await form.getByLabel("New password", { exact: true }).fill(nextPassword);
    await form.getByLabel("Repeat new password").fill(nextPassword);
    await form.getByRole("button", { name: "Change password" }).click();

    await expect(form.getByRole("status")).toHaveText(
      "Your password is changed. You are signed out on other devices.",
    );
    for (const label of ["Current password", "Repeat new password"]) {
      await expect(form.getByLabel(label)).toHaveValue("");
    }
    expect((await sessionInStub(request, account)).passwordChanges).toBe(1);

    // The new pair is in the cookies: once the access token is gone, the
    // session is renewed with it, and the old one renews nothing.
    const newToken = await refreshTokenIn(context);
    expect(newToken).not.toBe(oldToken);
    expect(await renews(request, oldToken)).toBe(false);
    await context.clearCookies({ name: "__Host-tb_access" });
    await page.reload();
    await expect(page).toHaveURL("/en/settings");

    // And the new password is the one that signs in.
    await (await signOutItem(page)).click();
    await expect(page).toHaveURL("/en/sign-in");
    await signIn(page, { ...account, password: nextPassword });
  });
});

test.describe("Settings › Account", () => {
  test("signs out on every device, this one too", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    const token = await refreshTokenIn(context);
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await expect(page).toHaveURL("/en/sign-in");
    await expect(signInHeading(page)).toBeVisible();
    expect(await sessionCookies(context)).toEqual({});
    const log = await sessionInStub(request, account);
    expect(log.everywhere).toBe(1);
    expect(await renews(request, token)).toBe(false);
  });

  test("stays signed in, and says so, when the API cannot sign out everywhere", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    const before = await sessionCookies(context);
    await sessionInStub(request, account, { everywhereFails: true });
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await expect(
      page.getByText("We couldn't sign you out on every device. Try again."),
    ).toBeVisible();
    await expect(page).toHaveURL("/en/settings");
    expect(await sessionCookies(context)).toEqual(before);
  });

  test("deletes the account from the dialog, with the keyboard alone", async ({
    page,
    context,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    const trigger = page.getByRole("button", { name: "Delete the account…" });
    // From the control before it.
    await page.getByRole("button", { name: "Sign out everywhere" }).focus();
    await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();

    // Opens with the focus on Cancel, and Escape closes it.
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("alertdialog", {
      name: "Delete the account?",
    });
    await expect(dialog).toBeVisible();
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    await expect(cancel).toBeFocused();
    expect(
      await cancel.evaluate((node) => node.matches(":focus-visible")),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // A wrong password keeps it open, with the error at the field.
    await page.keyboard.press("Space");
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    const password = dialog.getByLabel("Your password");
    await expect(password).toBeFocused();
    await page.keyboard.type("not-the-password-1");
    await page.keyboard.press("Enter");
    await expect(password).toHaveAccessibleDescription(
      "Wrong password. The account is not deleted.",
    );
    await expect(dialog).toBeVisible();
    await expect(password).toBeFocused();
    expect((await sessionInStub(request, account)).deleted).toBe(false);

    // The right one deletes it, and sign-in says so.
    await page.keyboard.type(account.password);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/en/sign-in?notice=deleted");
    await expect(page.getByRole("status")).toContainText(
      "Your account is deleted.",
    );
    expect(await sessionCookies(context)).toEqual({});
    expect((await sessionInStub(request, account)).deleted).toBe(true);

    // It is gone: the password no longer signs in.
    await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
    await page
      .getByRole("textbox", { name: "Password" })
      .fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Wrong e-mail or password.")).toBeVisible();
  });

  test("keeps the dialog and the account when another change holds it", async ({
    page,
    request,
  }) => {
    const account = await existingAccount(request);
    await openSettings(page, account);
    await sessionInStub(request, account, { busyDeletes: 1 });
    await page.getByRole("button", { name: "Delete the account…" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Your password").fill(account.password);
    await dialog.getByRole("button", { name: "Delete the account" }).click();
    await expect(
      dialog.getByLabel("Your password"),
    ).toHaveAccessibleDescription(
      "The account is being changed somewhere else right now. Try again in a moment.",
    );
    await expect(page).toHaveURL("/en/settings");
    expect((await sessionInStub(request, account)).deleted).toBe(false);
  });

  test("the notice is only for a deleted account", async ({ page }) => {
    await page.goto("/en/sign-in");
    await expect(signInHeading(page)).toBeVisible();
    await expect(page.getByText("Your account is deleted.")).toHaveCount(0);
    await page.goto("/nb/sign-in?notice=deleted");
    await expect(page.getByRole("status")).toContainText("Kontoen er slettet.");
  });
});
