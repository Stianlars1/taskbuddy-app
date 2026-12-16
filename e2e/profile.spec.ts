import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  existingAccount,
  profileInStub,
  signIn,
  type TestAccount,
} from "./support/account";
import { openUserMenu, userMenuButton } from "./support/shell";

// Settings › Profil (APP-4a): the names, the picture and the language saved
// on the account, and the picture in the sidebar. Pictures are made in the
// browser for each run; the stub tells what reached it.

type Picture = { name: string; mimeType: string; buffer: Buffer };

/**
 * A picture of noise (which compresses badly, so it is large) or of one
 * colour, drawn by the browser: `type` "png" or "jpeg".
 */
async function drawPicture(
  page: Page,
  options: {
    width: number;
    height: number;
    type: "png" | "jpeg";
    noise?: boolean;
  },
): Promise<Picture> {
  const base64 = await page.evaluate(async ({ width, height, type, noise }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    if (noise) {
      const image = context.createImageData(width, height);
      const values = new Uint32Array(image.data.buffer);
      for (let at = 0; at < values.length; at += 16_384) {
        crypto.getRandomValues(values.subarray(at, at + 16_384));
      }
      for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255;
      context.putImageData(image, 0, 0);
    } else {
      context.fillStyle = "#2363eb";
      context.fillRect(0, 0, width, height);
    }
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((made) => resolve(made!), `image/${type}`, 1),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text);
  }, options);
  return {
    name: `picture.${options.type === "jpeg" ? "jpg" : "png"}`,
    mimeType: `image/${options.type}`,
    buffer: Buffer.from(base64, "base64"),
  };
}

/** The JPEG with an EXIF orientation of 6: shown turned a quarter clockwise. */
function turned(jpeg: Picture): Picture {
  const exif = Buffer.from([
    0xff,
    0xe1,
    0x00,
    0x22,
    ...Buffer.from("Exif\0\0", "latin1"),
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x06,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
  const buffer = Buffer.concat([
    jpeg.buffer.subarray(0, 2),
    exif,
    jpeg.buffer.subarray(2),
  ]);
  return { ...jpeg, buffer };
}

const gif: Picture = {
  name: "picture.gif",
  mimeType: "image/gif",
  buffer: Buffer.from("R0lGODlhAQABAAAAACw=", "base64"),
};

const profile = (page: Page) => page.locator("#profile");
const pictureStatus = (page: Page) => profile(page).getByRole("status").first();
const nameStatus = (page: Page) =>
  profile(page).getByRole("form").getByRole("status");
const uploadButton = (page: Page) =>
  profile(page).getByRole("button", { name: "Upload a new picture" });
const removeButton = (page: Page) =>
  profile(page).getByRole("button", { name: "Remove the picture" });
const sidebarPicture = (page: Page) => userMenuButton(page).locator("img");

/**
 * Chooses a language in Settings › Language. Each choice shows today's date
 * once the page has it from the server: a click before then may land before
 * the page has hydrated, and does nothing.
 */
async function chooseLanguage(page: Page, name: string) {
  const choice = page
    .locator("#language:visible")
    .getByRole("radio", { name: new RegExp(`^${name}`) });
  await expect(choice).toContainText(/\d{4}/);
  await choice.click();
}

async function openProfile(page: Page, account: TestAccount) {
  await signIn(page, account);
  await page.goto("/en/settings#profile");
  await expect(uploadButton(page)).toBeVisible();
}

/** Chooses the file with the keyboard: the button opens the picker. */
async function choose(page: Page, picture: Picture) {
  await uploadButton(page).focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(picture);
}

test.describe("Settings › Profil", () => {
  test("changes the names with the keyboard, and the sidebar shows them", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    const last = profile(page).getByRole("textbox", { name: "Last name" });
    await expect(
      profile(page).getByRole("textbox", { name: "First name" }),
    ).toHaveValue("Kari");
    await expect(profile(page)).toContainText(account.email);
    // The address is text: nothing to change it with.
    await expect(
      profile(page).getByRole("textbox", { name: "E-mail" }),
    ).toHaveCount(0);

    await last.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("  Haugen Lie ");
    await page.keyboard.press("Enter");
    await expect(nameStatus(page)).toHaveText("The profile is saved.");
    await expect(last).toHaveValue("Haugen Lie");
    await expect(userMenuButton(page)).toContainText("Kari Haugen Lie");
    // Only what changed was sent, trimmed.
    expect((await profileInStub(page.request, account)).patches).toEqual([
      { lastName: "Haugen Lie" },
    ]);

    // Saved for good: the page as it comes from the server.
    await page.reload();
    await expect(last).toHaveValue("Haugen Lie");
  });

  test("saves one name when the other, untouched, breaks the rule", async ({
    page,
  }) => {
    // The old app took any last name, the empty one too.
    const account = await existingAccount(page.request);
    await profileInStub(page.request, account, { lastName: "" });
    await openProfile(page, account);
    const first = profile(page).getByRole("textbox", { name: "First name" });
    await first.fill("Ola");
    await first.press("Enter");
    await expect(nameStatus(page)).toHaveText("The profile is saved.");
    await expect(
      profile(page).getByRole("textbox", { name: "Last name" }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect((await profileInStub(page.request, account)).patches).toEqual([
      { firstName: "Ola" },
    ]);
  });

  test("checks the names before they are sent, and cancels", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    const first = profile(page).getByRole("textbox", { name: "First name" });
    await first.fill("   ");
    await profile(page)
      .getByRole("textbox", { name: "Last name" })
      .fill("x".repeat(101));
    await profile(page)
      .getByRole("button", { name: "Save the profile" })
      .click();
    await expect(first).toBeFocused();
    await expect(first).toHaveAccessibleDescription("Enter a name.");
    await expect(
      profile(page).getByText("100 characters at most."),
    ).toBeVisible();
    expect((await profileInStub(page.request, account)).patches).toEqual([]);

    await profile(page).getByRole("button", { name: "Cancel" }).click();
    await expect(first).toHaveValue("Kari");
    await expect(profile(page).getByText("Enter a name.")).toHaveCount(0);

    await profile(page)
      .getByRole("button", { name: "Save the profile" })
      .click();
    await expect(nameStatus(page)).toHaveText("No changes to save.");
    expect((await profileInStub(page.request, account)).patches).toEqual([]);
  });

  test("says when the account is busy, and when no answer came", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    const first = profile(page).getByRole("textbox", { name: "First name" });
    const save = profile(page).getByRole("button", {
      name: "Save the profile",
    });

    await profileInStub(page.request, account, { busyWrites: 1 });
    await first.fill("Ola");
    await save.click();
    await expect(nameStatus(page)).toHaveText(
      "The account is being changed somewhere else right now. Try again in a moment.",
    );
    await expect(first).toHaveValue("Ola");

    // Saved, but the answer is lost: read again, it is there.
    await profileInStub(page.request, account, { silentWrites: 1 });
    await save.click();
    await expect(nameStatus(page)).toHaveText("The profile is saved.");
    await expect(userMenuButton(page)).toContainText("Ola Nordmann");
  });

  test("chooses, replaces and removes the picture; the sidebar follows", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    await expect(sidebarPicture(page)).toHaveCount(0);
    await expect(removeButton(page)).toHaveCount(0);

    const small = await drawPicture(page, {
      width: 300,
      height: 200,
      type: "png",
    });
    await choose(page, small);
    await expect(pictureStatus(page)).toHaveText("The picture is saved.");
    await expect(uploadButton(page)).toBeFocused();
    // A small picture goes as it is.
    let stub = await profileInStub(page.request, account);
    expect(stub.uploads).toEqual([
      {
        contentType: "image/png",
        bytes: small.buffer.length,
        width: 300,
        height: 200,
      },
    ]);
    await expect(profile(page).locator("img")).toHaveAttribute(
      "src",
      /\/stub\/pictures\//,
    );
    await expect(sidebarPicture(page)).toHaveAttribute(
      "src",
      /\/stub\/pictures\//,
    );

    // Replaced by a JPEG.
    await choose(
      page,
      await drawPicture(page, { width: 120, height: 120, type: "jpeg" }),
    );
    await expect(pictureStatus(page)).toHaveText("The picture is saved.");
    stub = await profileInStub(page.request, account);
    expect(stub.uploads.map(({ contentType }) => contentType)).toEqual([
      "image/png",
      "image/jpeg",
    ]);

    await removeButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(pictureStatus(page)).toHaveText("The picture is removed.");
    await expect(removeButton(page)).toHaveCount(0);
    await expect(uploadButton(page)).toBeFocused();
    await expect(sidebarPicture(page)).toHaveCount(0);
    await expect(userMenuButton(page)).toContainText("KN");
    expect((await profileInStub(page.request, account)).hasPicture).toBe(false);
  });

  test("makes a large photo smaller and upright before it is sent", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    // 3000 x 1500 as stored, 1500 x 3000 as shown: a phone photo on its side.
    const photo = turned(
      await drawPicture(page, {
        width: 3000,
        height: 1500,
        type: "jpeg",
        noise: true,
      }),
    );
    expect(photo.buffer.length).toBeGreaterThan(4_000_000);
    await choose(page, photo);
    await expect(pictureStatus(page)).toHaveText("The picture is saved.");
    const [upload] = (await profileInStub(page.request, account)).uploads;
    expect(upload).toMatchObject({
      contentType: "image/jpeg",
      width: 1024,
      height: 2048,
    });
    expect(upload!.bytes).toBeLessThanOrEqual(4_000_000);
  });

  test("a PNG photo too large as PNG is sent as a JPEG", async ({ page }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    const photo = await drawPicture(page, {
      width: 2000,
      height: 1500,
      type: "png",
      noise: true,
    });
    expect(photo.buffer.length).toBeGreaterThan(4_000_000);
    await choose(page, photo);
    await expect(pictureStatus(page)).toHaveText("The picture is saved.");
    const [upload] = (await profileInStub(page.request, account)).uploads;
    expect(upload).toMatchObject({
      contentType: "image/jpeg",
      width: 2000,
      height: 1500,
    });
  });

  test("refuses what is neither JPG nor PNG without sending it", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    await choose(page, gif);
    await expect(pictureStatus(page)).toHaveText(
      "Choose a JPG or PNG picture.",
    );
    expect((await profileInStub(page.request, account)).uploads).toEqual([]);
    await expect(uploadButton(page)).toBeFocused();
  });

  for (const [answer, text] of [
    [413, "The picture is too large. Choose a smaller one."],
    [
      "TOO_MANY_PIXELS",
      "The picture has too many pixels. Choose a smaller one.",
    ],
    ["NOT_JPEG_OR_PNG", "Choose a JPG or PNG picture."],
    ["UNREADABLE", "The picture couldn't be read. Choose another one."],
    [408, "The upload took too long. Try again."],
    [503, "Many pictures are being uploaded right now. Try again in a moment."],
    [
      "busy",
      "The account is being changed somewhere else right now. Try again in a moment.",
    ],
  ] as const) {
    test(`keeps the picture the user has when the API answers ${answer}`, async ({
      page,
    }) => {
      const account = await existingAccount(page.request);
      await openProfile(page, account);
      await choose(
        page,
        await drawPicture(page, { width: 64, height: 64, type: "png" }),
      );
      await expect(pictureStatus(page)).toHaveText("The picture is saved.");
      const src = await sidebarPicture(page).getAttribute("src");

      await profileInStub(
        page.request,
        account,
        answer === "busy" ? { busyWrites: 1 } : { pictureRefusals: [answer] },
      );
      await choose(
        page,
        await drawPicture(page, { width: 80, height: 80, type: "jpeg" }),
      );
      await expect(pictureStatus(page)).toHaveText(text);
      await expect(uploadButton(page)).toBeFocused();
      // The picture is the one from before, in both places.
      await expect(sidebarPicture(page)).toHaveAttribute("src", src!);
      await expect(removeButton(page)).toBeVisible();
      expect((await profileInStub(page.request, account)).hasPicture).toBe(
        true,
      );
    });
  }

  test("reads the profile again when no answer came", async ({ page }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    await profileInStub(page.request, account, { silentWrites: 1 });
    await choose(
      page,
      await drawPicture(page, { width: 64, height: 64, type: "png" }),
    );
    await expect(pictureStatus(page)).toHaveText(
      "We got no answer. The picture shown now is the one that is saved.",
    );
    // It was saved after all: shown, and in the sidebar.
    await expect(removeButton(page)).toBeVisible();
    await expect(sidebarPicture(page)).toHaveAttribute(
      "src",
      /\/stub\/pictures\//,
    );
  });

  test("shows initials when the picture does not load", async ({ page }) => {
    const account = await existingAccount(page.request);
    await openProfile(page, account);
    await choose(
      page,
      await drawPicture(page, { width: 64, height: 64, type: "png" }),
    );
    await expect(pictureStatus(page)).toHaveText("The picture is saved.");
    await page.route("**/stub/pictures/**", (route) => route.abort());
    await page.reload();
    await expect(removeButton(page)).toBeVisible();
    await expect(userMenuButton(page)).toContainText("KN");
    await expect(profile(page)).toContainText("KN");
  });

  test("says so when the profile cannot be read", async ({ page }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    await profileInStub(page.request, account, { readFails: true });
    await page.goto("/nb/settings#profile");
    await expect(profile(page)).toContainText(
      "Fikk ikke hentet profilen. Last inn siden på nytt for å prøve igjen.",
    );
    // The rest of Settings is there.
    await expect(
      page.getByRole("heading", { name: "Passord", level: 2 }),
    ).toBeVisible();
  });

  test("reads the profile once for a load of Settings", async ({ page }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    await page.waitForLoadState("networkidle");
    const before = (await profileInStub(page.request, account)).meReads;
    await page.goto("/en/settings", { waitUntil: "networkidle" });
    // Both readers are on screen: the Profil section and the sidebar.
    await expect(uploadButton(page)).toBeVisible();
    await expect(userMenuButton(page)).toContainText("Kari");
    await page.waitForLoadState("networkidle");
    const after = (await profileInStub(page.request, account)).meReads;
    expect(after - before).toBe(1);
  });

  test("has Norwegian texts", async ({ page }) => {
    const account = await existingAccount(page.request);
    await profileInStub(page.request, account, { language: "nb" });
    await page.goto("/nb/sign-in");
    await page.getByRole("textbox", { name: "E-post" }).fill(account.email);
    await page.getByRole("textbox", { name: "Passord" }).fill(account.password);
    await page.getByRole("button", { name: "Logg inn" }).click();
    await expect(page).toHaveURL("/nb");
    await page.goto("/nb/settings#profile");
    await expect(
      profile(page).getByRole("button", { name: "Last opp nytt bilde" }),
    ).toBeVisible();
    await expect(profile(page)).toContainText(
      "Du logger inn med denne adressen.",
    );
    await profile(page).getByRole("textbox", { name: "Fornavn" }).fill("");
    await profile(page).getByRole("button", { name: "Lagre profilen" }).click();
    await expect(profile(page).getByText("Skriv inn et navn.")).toBeVisible();
  });
});

test.describe("the language on the account", () => {
  test("is saved from Settings", async ({ page }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    await page.goto("/en/settings#language");
    await chooseLanguage(page, "Norsk \\(bokmål\\)");
    await expect(page).toHaveURL("/nb/settings#language");
    await expect
      .poll(async () => (await profileInStub(page.request, account)).language)
      .toBe("nb");
    expect((await profileInStub(page.request, account)).patches).toEqual([
      { language: "nb" },
    ]);
  });

  for (const [browserLocale, signInPage, saved, lands] of [
    // A browser in Norwegian on the Norwegian page sets no cookie: an
    // account from the old app, in English, must not decide.
    ["nb-NO", "/nb/sign-in", "en", "/nb"],
    ["en-US", "/en/sign-in", "nb", "/en"],
  ] as const) {
    test(`after sign-in on ${signInPage} in a ${browserLocale} browser is the page's, with "${saved}" on the account`, async ({
      browser,
      request,
    }) => {
      const account = await existingAccount(request);
      await profileInStub(request, account, { language: saved });
      const context = await browser.newContext({ locale: browserLocale });
      const device = await context.newPage();
      await device.goto(signInPage);
      const nb = signInPage.startsWith("/nb");
      await device
        .getByRole("textbox", { name: nb ? "E-post" : "E-mail" })
        .fill(account.email);
      await device
        .getByRole("textbox", { name: nb ? "Passord" : "Password" })
        .fill(account.password);
      await device
        .getByRole("button", { name: nb ? "Logg inn" : "Sign in" })
        .click();
      await expect(device).toHaveURL(lands);
      // Signing in wrote nothing to the account.
      const profile = await profileInStub(request, account);
      expect(profile.language).toBe(saved);
      expect(profile.patches).toEqual([]);
      await context.close();
    });
  }

  test("after sign-in is the language of the page the address named", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await page.goto("/nb/settings");
    await expect(page).toHaveURL("/nb/sign-in?next=%2Fnb%2Fsettings");
    await page.getByRole("textbox", { name: "E-post" }).fill(account.email);
    await page.getByRole("textbox", { name: "Passord" }).fill(account.password);
    await page.getByRole("button", { name: "Logg inn" }).click();
    await expect(page).toHaveURL("/nb/settings");
  });

  test("is saved from the user menu", async ({ page }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    const menu = await openUserMenu(page);
    await menu.getByRole("menuitemradio", { name: "Norsk" }).click();
    await expect(page).toHaveURL("/nb");
    await expect
      .poll(async () => (await profileInStub(page.request, account)).language)
      .toBe("nb");
  });

  test("changes on screen before the save has answered", async ({ page }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    await profileInStub(page.request, account, { writeLate: 6_000 });
    await page.goto("/en/settings#language");
    await chooseLanguage(page, "Norsk \\(bokmål\\)");
    await expect(page).toHaveURL("/nb/settings#language", { timeout: 3_000 });
    await expect(
      page.getByRole("heading", { level: 1, name: "Innstillinger" }),
    ).toBeVisible({ timeout: 2_000 });
    expect((await profileInStub(page.request, account)).language).toBe("en");
    // The save goes on beside it.
    await expect
      .poll(async () => (await profileInStub(page.request, account)).language, {
        timeout: 10_000,
      })
      .toBe("nb");
  });

  // A failed save is tried again by choosing the language shown, with the
  // mouse or the keyboard (Space on a radio, Enter on a menu item).
  for (const how of ["mouse", "keyboard"] as const) {
    const pick = async (choice: Locator, key: "Space" | "Enter") => {
      if (how === "mouse") return choice.click();
      await choice.focus();
      await choice.press(key);
    };

    test(`is saved again when the language shown is chosen after a failure (${how})`, async ({
      page,
    }) => {
      const account = await existingAccount(page.request);
      await signIn(page, account);
      await page.goto("/en/settings#language");
      const radio = (name: RegExp) =>
        page.locator("#language:visible").getByRole("radio", { name });
      // The message is hidden while it is empty: found by its role in CSS.
      const status = page.locator("#language:visible [role=status]");
      // Chosen again without a failure: nothing to do.
      await expect(radio(/^English/)).toContainText(/\d{4}/);
      await pick(radio(/^English/), "Space");
      await expect(page).toHaveURL("/en/settings#language");
      expect((await profileInStub(page.request, account)).patches).toEqual([]);
      await profileInStub(page.request, account, { busyWrites: 1 });
      await chooseLanguage(page, "Norsk \\(bokmål\\)");
      await expect(status).toHaveText(/^Språket ble ikke lagret/);
      await pick(radio(/^Norsk \(bokmål\)/), "Space");
      await expect(status).toBeEmpty();
      await expect(page).toHaveURL("/nb/settings#language");
      await expect(radio(/^Norsk \(bokmål\)/)).toBeChecked();
      const { language, patches } = await profileInStub(page.request, account);
      expect(language).toBe("nb");
      expect(patches).toEqual([{ language: "nb" }, { language: "nb" }]);
    });

    test(`is saved again from the user menu after a failure (${how})`, async ({
      page,
    }) => {
      const account = await existingAccount(page.request);
      await signIn(page, account);
      const item = async (name: string) =>
        (await openUserMenu(page)).getByRole("menuitemradio", { name });
      // Without a failure, the language shown does nothing.
      await pick(await item("English"), "Enter");
      await expect(page).toHaveURL("/en");
      await profileInStub(page.request, account, { busyWrites: 1 });
      // The menu does not show the failure: wait for the save's answer.
      const answered = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.request().headers()["next-action"] !== undefined,
      );
      await pick(await item("Norsk"), "Enter");
      await answered;
      await expect(page).toHaveURL("/nb");
      await expect
        .poll(async () => (await profileInStub(page.request, account)).patches)
        .toEqual([{ language: "nb" }]);
      await pick(await item("Norsk"), "Enter");
      await expect
        .poll(async () => (await profileInStub(page.request, account)).language)
        .toBe("nb");
      expect((await profileInStub(page.request, account)).patches).toEqual([
        { language: "nb" },
        { language: "nb" },
      ]);
      await expect(page).toHaveURL("/nb");
    });
  }

  test("stays chosen on screen when it cannot be saved, and says so", async ({
    page,
  }) => {
    const account = await existingAccount(page.request);
    await signIn(page, account);
    await profileInStub(page.request, account, { busyWrites: 1 });
    await page.goto("/en/settings#language");
    await chooseLanguage(page, "Norsk \\(bokmål\\)");
    await expect(page).toHaveURL("/nb/settings#language");
    await expect(page.locator("#language").getByRole("status")).toHaveText(
      "Språket ble ikke lagret på kontoen. Det gjelder bare på denne enheten til du prøver igjen.",
    );
    await expect(
      page.getByRole("radio", { name: "Norsk (bokmål)" }),
    ).toBeChecked();
    expect((await profileInStub(page.request, account)).language).toBe("en");
  });
});
