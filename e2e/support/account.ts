import { randomUUID } from "node:crypto";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

import { stubURL } from "./addresses";

export type TestAccount = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
};

/**
 * Made up for one test. The first word of the address can make the stub API
 * fail: see `misbehave` in stub-api.mts.
 */
export function newAccount(firstWord = "person"): TestAccount {
  return {
    email: `${firstWord}-${randomUUID()}@example.test`,
    // Always has a letter and a digit.
    password: `a1-${randomUUID()}`,
    firstName: "Kari",
    lastName: "Nordmann",
  };
}

/** An account that exists in the stub API, made without the sign-up page. */
export async function existingAccount(
  request: APIRequestContext,
  account = newAccount(),
): Promise<TestAccount> {
  const response = await request.post(`${stubURL}/api/auth/sign-up`, {
    data: {
      ...account,
      username: account.email,
      displayName: `${account.firstName} ${account.lastName}`,
    },
  });
  expect(response.status()).toBe(200);
  return account;
}

/**
 * Asks the stub API how many times the account's session was refreshed. With
 * `away` it stops, or starts again, to answer whoever has the account's tokens.
 * With `late` it takes that many milliseconds to tell who the user is. With
 * `taskReadFails` reading one task fails (500), and the board does not. With
 * `busyPatches` that many of the next task patches are refused (409
 * TASK_BUSY), with `tooLargePatches` that many with 413 (too large), with
 * `heldMoves` that many of the next moves (409
 * BOARD_CHANGED). The `search` knobs make the search busy, too slow, or late
 * for one query.
 */
export async function inStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: {
    away?: boolean;
    late?: number;
    heldCreates?: number;
    taskReadFails?: boolean;
    /** How many of the next searches are refused with 429 SEARCH_BUSY. */
    searchBusy?: number;
    /** While true, every search is stopped with 503 SEARCH_UNAVAILABLE. */
    searchUnavailable?: boolean;
    /** A search for exactly `q` takes `ms` milliseconds; null for none. */
    searchLate?: { q: string; ms: number } | null;
    busyPatches?: number;
    tooLargePatches?: number;
    heldMoves?: number;
  } = {},
): Promise<{ refreshes: number }> {
  const response = await request.post(`${stubURL}/stub/account`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as { refreshes: number };
}

/** The bodies of the account's task patches the stub API got, oldest first. */
export async function patchesInStub(
  request: APIRequestContext,
  { email }: TestAccount,
): Promise<unknown[]> {
  const response = await request.post(`${stubURL}/stub/patches`, {
    data: { email },
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { patches: unknown[] }).patches;
}

/** Signs in through the form, and leaves the browser on the app's first page. */
export async function signIn(
  page: Page,
  { email, password }: Pick<TestAccount, "email" | "password">,
): Promise<void> {
  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
}

export type StubCardInput = {
  /** The status's code: "CREATED", "IN_PROGRESS", ... */
  status: string;
  title: string;
  priority?: "LOW" | "MEDIUM" | "HIGH";
  dueDate?: string;
  tags?: string[];
  commentCount?: number;
  attachmentCount?: number;
  checklist?: { done: number; total: number };
  /** Assigned to the board's owner. */
  assigned?: boolean;
  /** Only the task panel shows these. Items and files win over the counts. */
  description?: string;
  content?: string;
  checklistItems?: { text: string; done: boolean }[];
  attachments?: { fileName: string; mimeType: string; size: number | null }[];
};

/**
 * Gives the account a board with these cards, which the real API has no way
 * to do yet. Answers the board as GET /api/v2/boards/{id} would.
 */
export async function addBoard(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  name: string,
  cards: StubCardInput[] = [],
): Promise<StubBoardAnswer> {
  const response = await request.post(`${stubURL}/stub/board`, {
    data: { email, name, cards },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as StubBoardAnswer;
}

/** What the tests read of a board the stub answers. */
export type StubBoardAnswer = {
  id: number;
  version: number;
  columns: { cards: { id: number; title: string }[] }[];
};

/**
 * The checklist writes the stub API got for the account, oldest first. With
 * `max` a checklist takes that many items (CHECKLIST_FULL past it), with
 * `failing` that many of the next writes fail (500), and with `late` each
 * write takes that many milliseconds.
 */
export async function checklistInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: { max?: number; failing?: number; late?: number } = {},
): Promise<{ method: string; itemId: number | null; body: unknown }[]> {
  const response = await request.post(`${stubURL}/stub/checklist`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (
    (await response.json()) as {
      writes: { method: string; itemId: number | null; body: unknown }[];
    }
  ).writes;
}

/**
 * The account's time zone in the stub API (`POST /stub/time-zone`, not in the
 * API): `picked` makes a zone the user's pick (MANUAL), null makes it AUTO
 * again; `browser` is the zone a browser reported before; the API answers 400
 * for the ids in `unknown`. Answers the browser's
 * reports so far, as sent, and how many times the zone was read.
 */
export async function zoneInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: {
    picked?: string | null;
    browser?: string | null;
    unknown?: string[];
  } = {},
): Promise<{ reports: unknown[]; reads: number }> {
  const response = await request.post(`${stubURL}/stub/time-zone`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as { reports: unknown[]; reads: number };
}

/** What the stub API saw of the account's sessions (`POST /stub/session`). */
export type SessionLog = {
  /** Each `POST /api/v2/auth/sign-out`, and whether a bearer token came. */
  signOuts: { withAuthorization: boolean }[];
  everywhere: number;
  passwordChanges: number;
  /** Password changes and deletions asked for, answered or not. */
  passwordAttempts: number;
  deleteAttempts: number;
  deleted: boolean;
};

/**
 * The account's sign-outs, password changes and deletion in the stub API, by
 * e-mail (also after the account is deleted). With `signOutFails` or
 * `everywhereFails` that call fails (500), with `busyDeletes` that many
 * deletions are refused (409 ACCOUNT_BUSY), and with `late` a password change
 * or a deletion takes that many milliseconds.
 */
export async function sessionInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: {
    signOutFails?: boolean;
    everywhereFails?: boolean;
    busyDeletes?: number;
    late?: number;
  } = {},
): Promise<SessionLog> {
  const response = await request.post(`${stubURL}/stub/session`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as SessionLog;
}

export type ProfileInStub = {
  language: "nb" | "en";
  /** The bodies of `PATCH /api/v2/me`, oldest first. */
  patches: unknown[];
  /** How many times the app read `GET /api/v2/me`. */
  meReads: number;
  /** Each picture that reached the stub, oldest first. */
  uploads: {
    contentType: string;
    bytes: number;
    width: number | null;
    height: number | null;
  }[];
  hasPicture: boolean;
};

/**
 * The account's profile in the stub API, and its knobs: the language saved on
 * the account, how many of the next writes are refused with 409 ACCOUNT_BUSY
 * (`busyWrites`) or made and never answered (`silentWrites`), the answers of
 * the next uploads (`pictureRefusals`: a 400's `reason`, or 408, 413, 503),
 * whether reading the profile fails (`readFails`), how long a picture takes
 * (`pictureLate`) and how long a change of the names or the language takes
 * (`writeLate`). `firstName` and `lastName` store names as the old app may
 * have, without the rules.
 */
export async function profileInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: {
    language?: "nb" | "en";
    busyWrites?: number;
    silentWrites?: number;
    pictureRefusals?: (string | number)[];
    readFails?: boolean;
    pictureLate?: number;
    writeLate?: number;
    firstName?: string;
    lastName?: string;
  } = {},
): Promise<ProfileInStub> {
  const response = await request.post(`${stubURL}/stub/profile`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as ProfileInStub;
}

/**
 * Gives the account `tags` on no task, with a colour of their own when one is
 * given (cards added afterwards with the same names have these tags), deletes
 * the tags named in `remove` as another tab would, and with `readFails` makes
 * the reads of its tags fail (500) or work again.
 */
export async function tagsInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: {
    tags?: { name: string; color?: string }[];
    remove?: string[];
    readFails?: boolean;
  },
): Promise<void> {
  const response = await request.post(`${stubURL}/stub/tags`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
}

/**
 * The tag writes the stub API got for the account, oldest first. With `fail`
 * the next writes are refused in turn: "TAG_BUSY" (409), another code (500),
 * or "away" (no answer). With `ms` each write takes that long.
 */
export async function tagWritesInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: { fail?: string[]; ms?: number } = {},
): Promise<{ method: string; tagId: string; body: unknown }[]> {
  const response = await request.post(`${stubURL}/stub/tag-writes`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { sent: never[] }).sent;
}

export type ResetLog = {
  /** Forgot-password requests for the address that the API answered 204. */
  requests: number;
  /** The tokens of the reset mails to the address, oldest first. */
  tokens: string[];
  /** Reset-password requests that came with one of its tokens. */
  resetAttempts: number;
};

/**
 * What the stub API did with reset links for an address: the requests, the
 * mails (by their tokens, as a mail catcher shows them) and the resets. With
 * `resetFails` a reset with the address's link fails (500); with `expire` its
 * link is too old.
 */
export async function resetInStub(
  request: APIRequestContext,
  { email }: Pick<TestAccount, "email">,
  change: { resetFails?: boolean; expire?: boolean } = {},
): Promise<ResetLog> {
  const response = await request.post(`${stubURL}/stub/reset`, {
    data: { email, ...change },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as ResetLog;
}

/** Asks the stub API for a reset link, and answers its token. */
export async function resetToken(
  request: APIRequestContext,
  account: Pick<TestAccount, "email">,
): Promise<string> {
  const response = await request.post(
    `${stubURL}/api/v2/auth/forgot-password`,
    { data: { email: account.email } },
  );
  expect(response.status()).toBe(204);
  const { tokens } = await resetInStub(request, account);
  const token = tokens.at(-1);
  expect(token).toBeDefined();
  return token!;
}
