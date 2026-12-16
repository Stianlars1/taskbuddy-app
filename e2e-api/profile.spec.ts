import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  test as base,
} from "@playwright/test";

import { newAccount, type TestAccount } from "../e2e/support/account";
import { userMenuButton } from "../e2e/support/shell";

// Settings › Profil against the API on this machine: the names, the language
// on the account (not read at sign-in), and the refusals of a picture. Picture
// storage is off locally, so a picture the API can read is answered with a
// server error after the decode (taskbuddy-api README): the app's "failed".

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

type Session = { accessToken?: string; data?: { accessToken: string } };
type Me = { firstName: string; lastName: string; language: string };

const profile = (page: Page) => page.locator("#profile");
const pictureStatus = (page: Page) => profile(page).getByRole("status").first();
const uploadButton = (page: Page) =>
  profile(page).getByRole("button", { name: "Upload a new picture" });

async function signUp(request: APIRequestContext, apiURL: string) {
  const account = newAccount("profile");
  const response = await request.post(`${apiURL}/api/auth/sign-up`, {
    data: {
      ...account,
      username: account.email,
      displayName: `${account.firstName} ${account.lastName}`,
    },
  });
  expect(response.ok()).toBe(true);
  const session = (await response.json()) as Session;
  const token = session.accessToken ?? session.data?.accessToken;
  const me = async () => {
    const answer = await request.get(`${apiURL}/api/v2/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(answer.ok()).toBe(true);
    return (await answer.json()) as Me;
  };
  return { account, me };
}

/** Signs in on a sign-in page; the caller checks where it went. */
async function signInOn(page: Page, account: TestAccount, path: string) {
  await page.goto(path);
  const nb = path.startsWith("/nb");
  await page
    .getByRole("textbox", { name: nb ? "E-post" : "E-mail" })
    .fill(account.email);
  await page
    .getByRole("textbox", { name: nb ? "Passord" : "Password" })
    .fill(account.password);
  await page.getByRole("button", { name: nb ? "Logg inn" : "Sign in" }).click();
}

/** Chooses a file with the keyboard: the button opens the picker. */
async function choose(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await uploadButton(page).focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(file);
}

/** A device of its own, in a browser language: a new browser context. */
async function newDevice(browser: Browser, locale = "en-US") {
  const context = await browser.newContext({ locale });
  return { context, page: await context.newPage() };
}

test("the names, the language on the account and the picture's refusals", async ({
  page,
  browser,
  request,
  apiURL,
}) => {
  const { account, me } = await signUp(request, apiURL);
  await signInOn(page, account, "/en/sign-in");
  await expect(page).toHaveURL("/en");

  // The names: only what changed is sent; the sidebar follows.
  await page.goto("/en/settings#profile");
  const last = profile(page).getByRole("textbox", { name: "Last name" });
  await expect(last).toHaveValue(account.lastName);
  await last.fill("  Haugen Lie ");
  await last.press("Enter");
  await expect(profile(page).getByRole("form").getByRole("status")).toHaveText(
    "The profile is saved.",
  );
  await expect(userMenuButton(page)).toContainText("Kari Haugen Lie");
  expect(await me()).toMatchObject({
    firstName: account.firstName,
    lastName: "Haugen Lie",
  });
  // A name the API would refuse is not sent.
  await last.fill("x".repeat(101));
  await last.press("Enter");
  await expect(profile(page)).toContainText("100 characters at most.");
  expect((await me()).lastName).toBe("Haugen Lie");

  // The pictures. A GIF called .jpg is refused here, without a request.
  const gif = Buffer.from("R0lGODlhAQABAAAAACw=", "base64");
  await choose(page, { name: "gif.jpg", mimeType: "image/jpeg", buffer: gif });
  await expect(pictureStatus(page)).toHaveText("Choose a JPG or PNG picture.");
  await expect(uploadButton(page)).toBeFocused();
  // A JPEG's first bytes and nothing a decoder can read: the browser cannot
  // read it, so the API judges it.
  const broken = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(2048, 0x5a),
  ]);
  await choose(page, {
    name: "broken.jpg",
    mimeType: "image/jpeg",
    buffer: broken,
  });
  await expect(pictureStatus(page)).toHaveText(
    "The picture couldn't be read. Choose another one.",
  );
  // A real PNG: read by the API, then not stored (storage is off here).
  const png = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      canvas.getContext("2d")!.fillRect(0, 0, 64, 64);
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((made) => resolve(made!), "image/png"),
      );
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }),
  );
  await choose(page, { name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(pictureStatus(page)).toHaveText(
    "We couldn't save the picture. Your picture is unchanged. Try again.",
  );
  await expect(userMenuButton(page).locator("img")).toHaveCount(0);

  // The language: chosen in Settings, saved on the account.
  await page.goto("/en/settings#language");
  const norsk = page
    .locator("#language")
    .getByRole("radio", { name: /^Norsk \(bokmål\)/ });
  await expect(norsk).toContainText(/\d{4}/);
  await norsk.click();
  await expect(page).toHaveURL("/nb/settings#language");
  await expect.poll(async () => (await me()).language).toBe("nb");

  // Another device: the sign-in page's language opens, not the account's,
  // and signing in changes nothing on the account.
  const phone = await newDevice(browser);
  await signInOn(phone.page, account, "/en/sign-in");
  await expect(phone.page).toHaveURL("/en");
  expect((await me()).language).toBe("nb");
  await phone.context.close();

  // A Norwegian browser on the Norwegian page, with English on the account.
  // A fresh page: a switch back to a language whose page Next keeps hidden
  // doubles the hash (a fault older than this change, reported).
  await page.goto("/nb/settings#language");
  await page.reload();
  const english = page
    .locator("#language:visible")
    .getByRole("radio", { name: /^English/ });
  await expect(english).toContainText(/\d{4}/);
  await english.click();
  await expect(page).toHaveURL("/en/settings#language");
  await expect.poll(async () => (await me()).language).toBe("en");
  const tablet = await newDevice(browser, "nb-NO");
  await signInOn(tablet.page, account, "/nb/sign-in");
  await expect(tablet.page).toHaveURL("/nb");
  await tablet.context.close();
});
