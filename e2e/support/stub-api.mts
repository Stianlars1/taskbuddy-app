import { randomBytes, randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

// A stand-in for taskbuddy-api in the browser tests, started by Playwright
// (playwright.config.ts): `node e2e/support/stub-api.mts <port>`. It has the
// same answers as the real one for what the app uses, and forgets everything
// when it stops. `npm run test:integration` with its address in API_BASE_URL
// checks the likeness.
//
// What a test cannot make the real API do, it does for these e-mail addresses,
// by their first word: see `misbehave`. And for one account at a time, while it
// is signed in: see `POST /stub/account`.

type Account = {
  id: number;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  /** The API keeps one: signing in or refreshing ends the one before. */
  refreshToken?: string;
  /** How many times the session was refreshed. */
  refreshes: number;
  /** While true, the API does not answer whoever comes with its tokens. */
  away: boolean;
  /** How many milliseconds the API takes to tell who the user is. */
  late: number;
  boards: StubBoard[];
  /** The account's own tags (V6): a card holds them by id. */
  tags: StubTag[];
  /** How many of the next tasks made are refused with 409 BOARD_CHANGED. */
  heldCreates: number;
  /** While true, reading one task (GET /api/v2/tasks/{id}) fails with 500. */
  taskReadFails: boolean;
  /** How many of the next searches are refused with 429 SEARCH_BUSY. */
  searchBusy: number;
  /** While true, a search is stopped with 503 SEARCH_UNAVAILABLE. */
  searchUnavailable: boolean;
  /** A search for exactly this query takes `ms` milliseconds to answer. */
  searchLate: { q: string; ms: number } | null;
  /** A search of the account's is running. */
  searching: boolean;
  /** How many of the next task patches are refused with 409 TASK_BUSY. */
  busyPatches: number;
  /** How many of the next task patches are refused with 413, as one over
   * 256 KB would be (a text of 100 000 characters of several bytes each). */
  tooLargePatches: number;
  /** How many of the next moves are refused with 409 BOARD_CHANGED. */
  heldMoves: number;
  /** The bodies of the task patches, as sent, oldest first. */
  patches: unknown[];
};

type StubCard = {
  id: number;
  title: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | null;
  dueDate: string | null;
  tags: { id: number; name: string }[];
  commentCount: number;
  attachmentCount: number;
  checklist: { done: number; total: number };
  /** The id of the account the card is assigned to. */
  assigneeId: number | null;
  /** What only the task (GET /api/v2/tasks/{id}) shows. */
  description: string | null;
  content: string | null;
  checklistItems: { id: number; text: string; done: boolean }[];
  attachments: {
    id: number;
    fileName: string;
    mimeType: string;
    size: number | null;
  }[];
};

type StubTag = {
  id: number;
  name: string;
  /** One of `tagTones`, or null: the app colours it from its name. */
  color: string | null;
};

// The API's tag colours (TagPatch.TONES), the app's `tagTones`.
const tagTones = [
  "blue",
  "teal",
  "green",
  "amber",
  "red",
  "pink",
  "violet",
  "grey",
];

type StubBoard = {
  id: number;
  name: string;
  isDefault: boolean;
  version: number;
  /** The cards of each status, top first. */
  columns: Map<number, StubCard[]>;
};

// The API's statuses, by their fixed ids.
const statuses = new Map([
  [1, "PENDING"],
  [2, "IN_PROGRESS"],
  [3, "COMPLETED"],
  [4, "ON_HOLD"],
  [5, "CANCELLED"],
  [6, "DELETED"],
  [7, "CREATED"],
]);
// How long an account's reads of its tags take (`POST /stub/tags-late`), by
// e-mail, kept apart from the account's own settings.
const tagsLate = new Map<string, number>();
// Whose reads of their tags fail with 500 (`POST /stub/tags`), by e-mail.
const tagReadsFail = new Map<string, boolean>();
// What the account's next tag writes (PATCH and DELETE /api/v2/tags/{id}) do
// instead of their work, by e-mail (`POST /stub/tag-writes`): each is refused
// with that code (TAG_BUSY: 409, INTERNAL_ERROR: 500), or "away" gets no
// answer. And how long every tag write takes, and the bodies sent.
const tagWrites = new Map<
  string,
  {
    fail: string[];
    ms: number;
    sent: { method: string; tagId: string; body: unknown }[];
  }
>();
const tagWritesOf = (email: string) => {
  if (!tagWrites.has(email))
    tagWrites.set(email, { fail: [], ms: 0, sent: [] });
  return tagWrites.get(email)!;
};

// Ids are counted over all accounts, as in a database: another user's board
// has an id that exists.
let lastId = 0;
const nextId = () => (lastId += 1);

const hour = 60 * 60;
const day = 24 * hour;
// Every field the API requires on sign-up.
const signUpFields = [
  "email",
  "password",
  "username",
  "firstName",
  "lastName",
  "displayName",
];

const accounts = new Map<string, Account>();
const accessTokens = new Map<string, Account>();

/** Looks like the API's JWTs. The signature is noise: nobody can check it. */
function newToken({ id }: Account, lifetime: number): string {
  const encode = (part: unknown) =>
    Buffer.from(JSON.stringify(part)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: String(id), iat: now, exp: now + lifetime };
  const signature = randomBytes(32).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode(claims)}.${signature}`;
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** How the API says no, whatever the reason is. */
function refuse(response: ServerResponse): void {
  response.writeHead(403).end();
}

/** Like the API's v2 errors: { success, code, message, data }. */
function fail(
  response: ServerResponse,
  status: number,
  code: string,
  data: unknown = null,
): void {
  json(response, status, { success: false, code, message: code, data });
}

function newBoard(name: string, isDefault: boolean): StubBoard {
  return {
    id: nextId(),
    name,
    isDefault,
    version: 0,
    columns: new Map([...statuses.keys()].map((id) => [id, []])),
  };
}

/** Like the API: the cards that are not cancelled or deleted. */
const hiddenStatuses = new Set(
  [...statuses]
    .filter(([, code]) => code === "CANCELLED" || code === "DELETED")
    .map(([id]) => id),
);
const visibleTaskCountOf = (board: StubBoard) =>
  [...board.columns.entries()]
    .filter(([statusId]) => !hiddenStatuses.has(statusId))
    .reduce((n, [, cards]) => n + cards.length, 0);

const summaryOf = (board: StubBoard) => ({
  id: board.id,
  name: board.name,
  isDefault: board.isDefault,
  taskCount: [...board.columns.values()].reduce(
    (n, cards) => n + cards.length,
    0,
  ),
  visibleTaskCount: visibleTaskCountOf(board),
});

/**
 * Like the API (AssigneeDto): the first letter of each name, upper case, one
 * letter for one ("ß" stays "ß"); the name is both names, each trimmed.
 */
function assigneeOf(account: Account) {
  const names = [account.firstName, account.lastName].map((name) =>
    name.trim(),
  );
  // Composed first ("a" + a combining ring is "Å"), for the initials only.
  const letterOf = (name: string) => {
    const letter = Array.from(name.normalize("NFC"))[0] ?? "";
    const upper = letter.toUpperCase();
    return Array.from(upper).length === 1 ? upper : letter;
  };
  return {
    id: account.id,
    initials: names.map(letterOf).join(""),
    name: names.filter(Boolean).join(" "),
  };
}

// What a card on the board shows: the task's own fields stay out.
const cardOf = (owner: Account, card: StubCard) => ({
  id: card.id,
  title: card.title,
  priority: card.priority,
  dueDate: card.dueDate,
  tags: tagsOf(owner, card),
  commentCount: card.commentCount,
  attachmentCount: card.attachmentCount,
  checklist: card.checklist,
  // Today only the board's owner can be assigned.
  assignee: card.assigneeId === owner.id ? assigneeOf(owner) : null,
});

const boardOf = (owner: Account, board: StubBoard) => ({
  id: board.id,
  name: board.name,
  isDefault: board.isDefault,
  version: board.version,
  visibleTaskCount: visibleTaskCountOf(board),
  columns: [...board.columns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([statusId, cards]) => ({
      statusId,
      code: statuses.get(statusId),
      name: statuses.get(statusId),
      cards: cards.map((card) => cardOf(owner, card)),
    })),
});

/** A card as GET /api/v2/tasks/{id} answers it. The times are fixed. */
function taskOf(owner: Account, card: StubCard, statusId: number) {
  const boardIds = owner.boards
    .filter((board) =>
      [...board.columns.values()].some((cards) => cards.includes(card)),
    )
    .map(({ id }) => id)
    .sort((a, b) => a - b);
  const { assignee } = cardOf(owner, card);
  return {
    id: card.id,
    title: card.title,
    description: card.description,
    content: card.content,
    statusId,
    priority: card.priority,
    dueDate: card.dueDate,
    tags: tagsOf(owner, card),
    boardIds,
    commentCount: card.commentCount,
    attachments: card.attachments,
    assignee,
    checklist: {
      done: card.checklistItems.filter(({ done }) => done).length,
      total: card.checklistItems.length,
      items: card.checklistItems,
    },
    createdAt: "2026-12-09T10:15:30.123Z",
    updatedAt: "2026-12-09T10:15:30.123Z",
  };
}

// Like the API's SearchQuery: q trimmed, 1 to 100 code points, no control
// character, no lone surrogate; limit 1 to 50; nothing else, nothing twice.
function searchQueryOf(url: URL): { q: string; limit: number } | null {
  const names = [...url.searchParams.keys()];
  if (names.some((name) => name !== "q" && name !== "limit")) return null;
  const qs = url.searchParams.getAll("q");
  const limits = url.searchParams.getAll("limit");
  if (qs.length !== 1 || limits.length > 1) return null;
  // Before it is trimmed, as the API does.
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(qs[0])) return null;
  const q = qs[0].trim();
  const length = Array.from(q).length;
  if (length < 1 || length > 100) return null;
  if (/[\ud800-\udfff]/u.test(q)) return null;
  if (limits.length === 0) return { q, limit: 20 };
  if (!/^[1-9][0-9]{0,2}$/.test(limits[0])) return null;
  const limit = Number(limits[0]);
  return limit <= 50 ? { q, limit } : null;
}

/**
 * Like the API's search (SearchV2Service): the caller's tasks whose title,
 * description, rich text read as text, or a tag name holds `q`, ignoring
 * case; never one in DELETED; title hits first. The API then puts the most
 * recently changed first; the stub has no such time, and puts the newest
 * (highest id) first instead.
 */
function searchHits(account: Account, q: string, limit: number) {
  const needle = q.toLowerCase();
  const holds = (text: string | null) =>
    text !== null && text.toLowerCase().includes(needle);
  const textOf = (content: string | null) =>
    content === null
      ? null
      : content
          .replace(/<[^>]*>/g, " ")
          .replaceAll("&nbsp;", " ")
          .replaceAll("&lt;", "<")
          .replaceAll("&gt;", ">")
          .replaceAll("&quot;", '"')
          .replaceAll("&#39;", "'")
          .replaceAll("&amp;", "&");
  const found = new Map<number, { card: StubCard; statusId: number }>();
  for (const board of account.boards) {
    for (const [statusId, cards] of board.columns) {
      if (statuses.get(statusId) === "DELETED") continue;
      for (const card of cards) {
        const hit =
          holds(card.title) ||
          holds(card.description) ||
          holds(textOf(card.content)) ||
          card.tags.some(({ name }) => holds(name));
        if (hit) found.set(card.id, { card, statusId });
      }
    }
  }
  return [...found.values()]
    .sort(
      (a, b) =>
        Number(holds(b.card.title)) - Number(holds(a.card.title)) ||
        b.card.id - a.card.id,
    )
    .slice(0, limit)
    .map(({ card, statusId }) => {
      const task = taskOf(account, card, statusId);
      return {
        id: task.id,
        title: task.title,
        statusId: task.statusId,
        boardIds: task.boardIds,
        priority: task.priority,
        dueDate: task.dueDate,
        tags: task.tags,
      };
    });
}

/** The account a v2 call is made for, or the reason there is none. */
function caller(request: IncomingMessage): Account | "unauthorized" {
  const token = request.headers.authorization?.replace(/^Bearer /, "");
  return accessTokens.get(token ?? "") ?? "unauthorized";
}

const userOf = ({ id, email, firstName, lastName }: Account) => ({
  id,
  email,
  firstName,
  lastName,
  // On a host that does not exist: nothing may ever ask for it.
  profilePictureUrl: `https://pictures.example/${id}.png`,
});

function openSession(response: ServerResponse, account: Account): void {
  const accessToken = newToken(account, hour);
  account.refreshToken = newToken(account, 30 * day);
  accessTokens.set(accessToken, account);
  json(response, 200, {
    accessToken,
    refreshToken: account.refreshToken,
    user: { ...userOf(account), locale: null },
  });
}

/** True when the address is one of those that make the API fail. */
async function misbehave(
  email: string,
  response: ServerResponse,
): Promise<boolean> {
  switch (email.split("-", 1)[0]) {
    case "unreachable":
      response.destroy();
      return true;
    case "broken":
      json(response, 500, { status: 500, error: "Internal Server Error" });
      return true;
    case "explained":
      json(response, 400, { message: "This address is blocked." });
      return true;
    case "slow":
      // Long enough to look at the form while it waits.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      return false;
    default:
      return false;
  }
}

async function readText(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function readBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const body: unknown = JSON.parse(await readText(request));
  return typeof body === "object" && body !== null ? { ...body } : {};
}

/** Like the API (V2Text.line): a trimmed line of 1 to `max` code points. */
function textLine(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // Before it is trimmed, as the API checks: " x\t" is refused.
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return null;
  if (/[\ud800-\udfff]/u.test(value)) return null;
  const text = value.trim();
  const length = Array.from(text).length;
  return length >= 1 && length <= max ? text : null;
}

/**
 * Like the API (TagV2Service.idsFor): the account's own tag of that name,
 * found ignoring case (its stored spelling stays), or a new one as written.
 */
function tagFor(account: Account, name: string): { id: number; name: string } {
  const key = name.toLowerCase();
  let tag = account.tags.find((one) => one.name.toLowerCase() === key);
  if (!tag) {
    tag = { id: nextId(), name, color: null };
    account.tags.push(tag);
  }
  return { id: tag.id, name: tag.name };
}

/** A card's tags as the API answers them: with the colour. */
const tagsOf = (owner: Account, card: StubCard) =>
  card.tags.map(({ id, name }) => ({
    id,
    name,
    color: owner.tags.find((tag) => tag.id === id)?.color ?? null,
  }));

/** Every card of the account's. */
const cardsOf = (account: Account) =>
  account.boards.flatMap((board) => [...board.columns.values()].flat());

/** Like the API (TagSummaryDto): id, name, colour and how many tasks have it. */
const tagSummaryOf = (account: Account, tag: StubTag) => ({
  id: tag.id,
  name: tag.name,
  color: tag.color,
  taskCount: cardsOf(account).filter((card) =>
    card.tags.some(({ id }) => id === tag.id),
  ).length,
});

/** Like the API (TaskPatch.date): a real day, from 1970-01-02. */
function isDueDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= days[month - 1] &&
    value >= "1970-01-02"
  );
}

/** The largest task patch the API reads (V2JsonBody.TASK_PATCH_MAX_BYTES). */
const taskPatchMaxBytes = 256 * 1024;
const patchFields = [
  "title",
  "dueDate",
  "assigneeId",
  "priority",
  "content",
  "description",
  "tags",
];

// The checklist of a task (ChecklistV2Controller), with knobs of its own for
// the tests, kept apart from the account's: `POST /stub/checklist`.

/** The largest body the API reads on these routes (V2JsonBody). */
const checklistMaxBytes = 16 * 1024;

type ChecklistKnobs = {
  /** The most items a checklist takes (the API's is 100): CHECKLIST_FULL. */
  max: number;
  /** How many of the next checklist writes fail with 500. */
  failing: number;
  /** How many milliseconds a checklist write takes. */
  late: number;
  /** The writes, as sent, oldest first. */
  writes: { method: string; itemId: number | null; body: unknown }[];
};

const checklistKnobs = new Map<Account, ChecklistKnobs>();
function knobsOf(account: Account): ChecklistKnobs {
  let knobs = checklistKnobs.get(account);
  if (!knobs) {
    knobs = { max: 100, failing: 0, late: 0, writes: [] };
    checklistKnobs.set(account, knobs);
  }
  return knobs;
}

/** True when it answered: a checklist route, or the stub's own. */
async function answerChecklist(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  // Not in the API: { email, max?, failing?, late? }, answering the writes.
  if (`${request.method} ${request.url}` === "POST /stub/checklist") {
    const body = await readBody(request);
    const account = accounts.get(String(body.email));
    if (!account) return (refuse(response), true);
    const knobs = knobsOf(account);
    if (typeof body.max === "number") knobs.max = body.max;
    if (typeof body.failing === "number") knobs.failing = body.failing;
    if (typeof body.late === "number") knobs.late = body.late;
    json(response, 200, { writes: knobs.writes });
    return true;
  }

  const path =
    /^\/api\/v2\/tasks\/(\d+)\/checklist(?:\/(\d+)(\/position)?)?$/.exec(
      request.url ?? "",
    );
  if (!path) return false;
  const [, taskPart, itemPart, position] = path;
  const route =
    request.method === "GET" && !itemPart
      ? "list"
      : request.method === "POST" && !itemPart
        ? "add"
        : request.method === "PATCH" && itemPart && !position
          ? "patch"
          : request.method === "PUT" && position
            ? "move"
            : request.method === "DELETE" && itemPart && !position
              ? "delete"
              : null;
  if (!route) return (fail(response, 405, "METHOD_NOT_ALLOWED"), true);
  const account = caller(request);
  if (account === "unauthorized") {
    return (fail(response, 401, "UNAUTHORIZED"), true);
  }
  if (account.away) return (response.destroy(), true);
  const knobs = knobsOf(account);

  // The body is read first, as the API's controller does: a body it does not
  // take is a 400 whosever the task is.
  let body: Record<string, unknown> = {};
  if (route === "add" || route === "patch" || route === "move") {
    const text = await readText(request);
    if (Buffer.byteLength(text) > checklistMaxBytes) {
      return (fail(response, 413, "PAYLOAD_TOO_LARGE"), true);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    body = parsed as Record<string, unknown>;
    const fields = {
      add: ["text", "index"],
      patch: ["text", "done"],
      move: ["index"],
    }[route];
    const has = (field: string) => Object.hasOwn(body, field);
    const isInt = (value: unknown) =>
      typeof value === "number" && Number.isInteger(value);
    const valid =
      Object.keys(body).every((field) => fields.includes(field)) &&
      (route !== "add" || textLine(body.text, 500) !== null) &&
      (route !== "patch" ||
        !has("text") ||
        textLine(body.text, 500) !== null) &&
      (route !== "patch" || !has("done") || typeof body.done === "boolean") &&
      (route !== "add" || !has("index") || isInt(body.index)) &&
      (route !== "move" || isInt(body.index));
    if (!valid) return (fail(response, 400, "VALIDATION_FAILED"), true);
  }

  const card = account.boards
    .flatMap((board) => [...board.columns.values()].flat())
    .find(({ id }) => id === Number(taskPart));
  if (!card) return (fail(response, 404, "NOT_FOUND"), true);
  const items = card.checklistItems;
  const itemAt = items.findIndex(({ id }) => id === Number(itemPart));
  const answer = (status: number) => {
    // The board's card counts its checklist too.
    card.checklist = {
      done: items.filter(({ done }) => done).length,
      total: items.length,
    };
    json(response, status, {
      taskId: card.id,
      ...card.checklist,
      items,
    });
    return true;
  };
  if (route === "list") return answer(200);

  knobs.writes.push({
    method: request.method ?? "",
    itemId: itemPart ? Number(itemPart) : null,
    body: route === "delete" ? null : body,
  });
  await new Promise((resolve) => setTimeout(resolve, knobs.late));
  if (knobs.failing > 0) {
    knobs.failing -= 1;
    return (fail(response, 500, "INTERNAL_ERROR"), true);
  }

  if (route === "add") {
    if (items.length >= knobs.max) {
      return (fail(response, 409, "CHECKLIST_FULL"), true);
    }
    const index = (body.index as number | undefined) ?? items.length;
    if (index < 0 || index > items.length) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    items.splice(index, 0, {
      id: nextId(),
      text: textLine(body.text, 500)!,
      done: false,
    });
    return answer(201);
  }
  if (itemAt < 0) return (fail(response, 404, "NOT_FOUND"), true);
  if (route === "patch") {
    const item = items[itemAt];
    if (Object.hasOwn(body, "text")) item.text = textLine(body.text, 500)!;
    if (Object.hasOwn(body, "done")) item.done = body.done as boolean;
    return answer(200);
  }
  if (route === "move") {
    const index = body.index as number;
    if (index < 0 || index > items.length - 1) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    const [item] = items.splice(itemAt, 1);
    items.splice(index, 0, item);
    return answer(200);
  }
  items.splice(itemAt, 1);
  return answer(200);
}

// The user's time zone (TimeZoneV2Controller), with knobs of its own for the
// tests, kept apart from the account's: `POST /stub/time-zone`.

type ZoneState = {
  /** The zone the user picked (MANUAL), or null for AUTO. */
  picked: string | null;
  /** The browser's last report. */
  browser: string | null;
  /**
   * The user's own zone (`user_settings.time_zone`): set by a pick, kept after
   * a switch back to AUTO, which answers it until the browser reports.
   */
  own: string | null;
  /** Ids the stub answers with 400, as the API does for one the JVM does not know. */
  unknown: string[];
  /** The browser reports, as sent (also the refused ones), oldest first. */
  reports: unknown[];
  /** How many times `GET /api/v2/time-zone` was asked. */
  reads: number;
};

const zoneStates = new Map<Account, ZoneState>();
function zoneOf(account: Account): ZoneState {
  let state = zoneStates.get(account);
  if (!state) {
    state = {
      picked: null,
      browser: null,
      own: null,
      unknown: [],
      reports: [],
      reads: 0,
    };
    zoneStates.set(account, state);
  }
  return state;
}

/**
 * Like the API (TimeZoneV2Service.read): MANUAL the pick; AUTO the browser's
 * last report, else the user's own zone, else `UTC`.
 */
function zoneAnswerOf(state: ZoneState) {
  return state.picked
    ? { timeZone: state.picked, timeZoneMode: "MANUAL" }
    : { timeZone: state.browser ?? state.own ?? "UTC", timeZoneMode: "AUTO" };
}

/**
 * A zone the API knows. The JVM's ids are case-exact ("europe/oslo" is not
 * one, though `Intl` takes it): every part of an IANA id starts with a
 * capital ("UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+1").
 */
function isKnownZone(state: ZoneState, value: unknown): value is string {
  if (typeof value !== "string" || state.unknown.includes(value)) return false;
  if (!/^[A-Za-z][A-Za-z0-9/_+-]{0,49}$/.test(value)) return false;
  if (value.split("/").some((part) => !/^[A-Z]/.test(part))) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** True when it answered: a time-zone route, or the stub's own. */
async function answerTimeZone(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const route = `${request.method} ${request.url}`;
  // Not in the API: { email, picked?, browser?, unknown? }, answering what was
  // asked. `browser` is the zone a browser reported before.
  if (route === "POST /stub/time-zone") {
    const body = await readBody(request);
    const account = accounts.get(String(body.email));
    if (!account) return (refuse(response), true);
    const state = zoneOf(account);
    if (body.picked === null || typeof body.picked === "string") {
      state.picked = body.picked;
      // A pick is the user's own zone too (`time_zone`), kept after AUTO.
      if (body.picked !== null) state.own = body.picked;
    }
    if (body.browser === null || typeof body.browser === "string") {
      state.browser = body.browser;
    }
    if (Array.isArray(body.unknown)) state.unknown = body.unknown.map(String);
    json(response, 200, { reports: state.reports, reads: state.reads });
    return true;
  }
  if (
    route !== "GET /api/v2/time-zone" &&
    route !== "PUT /api/v2/time-zone/browser" &&
    route !== "PUT /api/v2/time-zone"
  ) {
    return false;
  }
  const account = caller(request);
  if (account === "unauthorized") {
    return (fail(response, 401, "UNAUTHORIZED"), true);
  }
  if (account.away) return (response.destroy(), true);
  const state = zoneOf(account);
  if (route === "GET /api/v2/time-zone") {
    state.reads += 1;
    json(response, 200, zoneAnswerOf(state));
    return true;
  }
  let body: unknown;
  try {
    body = JSON.parse(await readText(request));
  } catch {
    return (fail(response, 400, "VALIDATION_FAILED"), true);
  }
  const fields =
    typeof body === "object" && body !== null ? Object.keys(body) : [];
  const values = (body ?? {}) as Record<string, unknown>;
  if (route === "PUT /api/v2/time-zone/browser") {
    state.reports.push(body);
    // Exactly { timeZone }, a zone the API knows.
    if (fields.join() !== "timeZone" || !isKnownZone(state, values.timeZone)) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    state.browser = values.timeZone;
    json(response, 200, zoneAnswerOf(state));
    return true;
  }
  // PUT /api/v2/time-zone: exactly { timeZoneMode, timeZone }.
  const mode = values.timeZoneMode;
  if (
    fields.length !== 2 ||
    (mode !== "AUTO" && mode !== "MANUAL") ||
    !isKnownZone(state, values.timeZone)
  ) {
    return (fail(response, 400, "VALIDATION_FAILED"), true);
  }
  if (mode === "MANUAL") {
    state.picked = values.timeZone;
    state.own = values.timeZone;
  } else {
    state.picked = null;
    state.browser = values.timeZone;
  }
  json(response, 200, zoneAnswerOf(state));
  return true;
}

// The sessions and the account itself (AuthV2Controller, MeV2Controller), with
// a log and knobs of their own for the tests, kept by e-mail so that they
// outlive a deleted account: `POST /stub/session`.

type SessionLog = {
  /** Each `POST /api/v2/auth/sign-out`: whether it came with a bearer token. */
  signOuts: { withAuthorization: boolean }[];
  /** How many times every session was ended. */
  everywhere: number;
  /** How many times the password was changed. */
  passwordChanges: number;
  /** How many password changes and deletions were asked for, answered or not. */
  passwordAttempts: number;
  deleteAttempts: number;
  /** Whether the account was deleted. */
  deleted: boolean;
  /** While true, sign-out fails with 500 (the API's own fault). */
  signOutFails: boolean;
  /** While true, sign-out-everywhere fails with 500. */
  everywhereFails: boolean;
  /** How many of the next deletions are refused with 409 ACCOUNT_BUSY. */
  busyDeletes: number;
  /** How many milliseconds a password change or a deletion takes. */
  late: number;
};

const sessionLogs = new Map<string, SessionLog>();
function sessionLogOf(email: string): SessionLog {
  let log = sessionLogs.get(email);
  if (!log) {
    log = {
      signOuts: [],
      everywhere: 0,
      passwordChanges: 0,
      passwordAttempts: 0,
      deleteAttempts: 0,
      deleted: false,
      signOutFails: false,
      everywhereFails: false,
      busyDeletes: 0,
      late: 0,
    };
    sessionLogs.set(email, log);
  }
  return log;
}

/** Like the API (NewPasswordRules): the first rule a new password breaks. */
function brokenPasswordRule(password: string): string | null {
  if (Array.from(password).length < 8) return "TOO_SHORT";
  if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    return "TOO_SIMPLE";
  }
  if (Buffer.byteLength(password, "utf8") > 72) return "TOO_LONG";
  return null;
}

/** A JSON object with exactly these string fields, as V2JsonBody reads it. */
async function stringFields(
  request: IncomingMessage,
  names: string[],
): Promise<Record<string, string> | null> {
  let body: unknown;
  try {
    body = JSON.parse(await readText(request));
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const values = body as Record<string, unknown>;
  const keys = Object.keys(values).sort();
  if (keys.join() !== [...names].sort().join()) return null;
  if (!names.every((name) => typeof values[name] === "string")) return null;
  return values as Record<string, string>;
}

/** True when it answered: a session or account route, or the stub's own. */
async function answerSessions(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const route = `${request.method} ${request.url}`;
  // Not in the API: { email, signOutFails?, everywhereFails?, busyDeletes?,
  // late? }, answering the log.
  if (route === "POST /stub/session") {
    const body = await readBody(request);
    const log = sessionLogOf(String(body.email));
    if (typeof body.signOutFails === "boolean") {
      log.signOutFails = body.signOutFails;
    }
    if (typeof body.everywhereFails === "boolean") {
      log.everywhereFails = body.everywhereFails;
    }
    if (typeof body.busyDeletes === "number")
      log.busyDeletes = body.busyDeletes;
    if (typeof body.late === "number") log.late = body.late;
    const {
      signOuts,
      everywhere,
      passwordChanges,
      passwordAttempts,
      deleteAttempts,
      deleted,
    } = log;
    json(response, 200, {
      signOuts,
      everywhere,
      passwordChanges,
      passwordAttempts,
      deleteAttempts,
      deleted,
    });
    return true;
  }

  // Like the API: 204 for any token, known or not. A bearer token that is
  // sent must be valid, as on every route.
  if (route === "POST /api/v2/auth/sign-out") {
    const withAuthorization = request.headers.authorization !== undefined;
    if (withAuthorization && caller(request) === "unauthorized") {
      return (fail(response, 401, "INVALID_TOKEN"), true);
    }
    const body = await stringFields(request, ["refreshToken"]);
    if (!body) return (fail(response, 400, "VALIDATION_FAILED"), true);
    const account = [...accounts.values()].find(
      ({ refreshToken }) => refreshToken && refreshToken === body.refreshToken,
    );
    if (account) {
      const log = sessionLogOf(account.email);
      log.signOuts.push({ withAuthorization });
      if (account.away) return (response.destroy(), true);
      if (log.signOutFails) {
        json(response, 500, { status: 500, error: "Internal Server Error" });
        return true;
      }
      account.refreshToken = undefined;
    }
    response.writeHead(204).end();
    return true;
  }

  const routes = [
    "POST /api/v2/auth/sign-out-everywhere",
    "PUT /api/v2/me/password",
    "DELETE /api/v2/me",
  ];
  if (!routes.includes(route)) return false;
  const account = caller(request);
  if (account === "unauthorized") {
    return (fail(response, 401, "UNAUTHENTICATED"), true);
  }
  const log = sessionLogOf(account.email);
  if (route === "PUT /api/v2/me/password") log.passwordAttempts += 1;
  if (route === "DELETE /api/v2/me") log.deleteAttempts += 1;
  if (account.away) return (response.destroy(), true);

  // Access tokens stay valid until they expire, as in the API.
  if (route === "POST /api/v2/auth/sign-out-everywhere") {
    if (log.everywhereFails) {
      json(response, 500, { status: 500, error: "Internal Server Error" });
      return true;
    }
    log.everywhere += 1;
    account.refreshToken = undefined;
    response.writeHead(204).end();
    return true;
  }

  await new Promise((resolve) => setTimeout(resolve, log.late));
  if (route === "PUT /api/v2/me/password") {
    const body = await stringFields(request, [
      "currentPassword",
      "newPassword",
    ]);
    if (!body) return (fail(response, 400, "VALIDATION_FAILED"), true);
    const broken = brokenPasswordRule(body.newPassword);
    if (broken) {
      fail(response, 400, "VALIDATION_FAILED", {
        field: "newPassword",
        reason: broken,
      });
      return true;
    }
    if (body.currentPassword !== account.password) {
      return (fail(response, 403, "INCORRECT_PASSWORD"), true);
    }
    if (body.newPassword === account.password) {
      return (fail(response, 400, "PASSWORD_UNCHANGED"), true);
    }
    account.password = body.newPassword;
    log.passwordChanges += 1;
    // Every refresh token from before is revoked; a new pair for this device.
    const accessToken = newToken(account, hour);
    account.refreshToken = newToken(account, 30 * day);
    accessTokens.set(accessToken, account);
    json(response, 200, { accessToken, refreshToken: account.refreshToken });
    return true;
  }

  // DELETE /api/v2/me: exactly { password }.
  const body = await stringFields(request, ["password"]);
  if (!body) return (fail(response, 400, "VALIDATION_FAILED"), true);
  if (body.password !== account.password) {
    return (fail(response, 403, "INCORRECT_PASSWORD"), true);
  }
  if (log.busyDeletes > 0) {
    log.busyDeletes -= 1;
    return (fail(response, 409, "ACCOUNT_BUSY"), true);
  }
  accounts.delete(account.email);
  for (const [token, owner] of accessTokens) {
    if (owner === account) accessTokens.delete(token);
  }
  log.deleted = true;
  response.writeHead(204).end();
  return true;
}

// The profile (MeV2Controller: GET and PATCH /api/v2/me, the picture), with
// knobs and a log of their own for the tests, kept by e-mail:
// `POST /stub/profile`. The picture is served by the stub itself, at a link
// that is new on every read, as the API's signed links are.

type StubPicture = { bytes: Buffer; contentType: string };

type ProfileState = {
  /** `user_settings.language`: "en" until it is changed, as in the API. */
  language: "nb" | "en";
  picture: StubPicture | null;
  /** The bodies of `PATCH /api/v2/me`, as sent, oldest first. */
  patches: unknown[];
  /** How many times `GET /api/v2/me` was asked for. */
  meReads: number;
  /** Each picture that reached the stub: its type, size and dimensions. */
  uploads: {
    contentType: string;
    bytes: number;
    width: number | null;
    height: number | null;
  }[];
  /** How many of the next writes are refused with 409 ACCOUNT_BUSY. */
  busyWrites: number;
  /**
   * The answer of the next uploads, one each: a `reason` of a 400, or a
   * status (408, 413, 503) of its own. The picture is not stored.
   */
  pictureRefusals: (string | number)[];
  /** How many of the next writes are made but never answered. */
  silentWrites: number;
  /** While true, GET /api/v2/me fails with 500. */
  readFails: boolean;
  /** How many milliseconds a picture takes. */
  pictureLate: number;
  /** How many milliseconds a change of the names or the language takes. */
  writeLate: number;
};

const profiles = new Map<string, ProfileState>();
function profileOf(email: string): ProfileState {
  let state = profiles.get(email);
  if (!state) {
    state = {
      language: "en",
      picture: null,
      patches: [],
      meReads: 0,
      uploads: [],
      busyWrites: 0,
      pictureRefusals: [],
      silentWrites: 0,
      readFails: false,
      pictureLate: 0,
      writeLate: 0,
    };
    profiles.set(email, state);
  }
  return state;
}

/** The links handed out: each opens one picture, as a signed link does. */
const pictureLinks = new Map<string, StubPicture>();

/** Like PictureImage.sniff: the type by the first bytes. */
function sniffPicture(bytes: Buffer): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return png.every((byte, index) => bytes[index] === byte) ? "image/png" : null;
}

/** Width and height from a PNG's header or a JPEG's frame, or null. */
function dimensionsOf(bytes: Buffer): { width: number; height: number } | null {
  if (bytes[0] === 0x89 && bytes.length >= 24) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    const length = bytes.readUInt16BE(at + 2);
    // SOF0 to SOF15, without DHT (C4), JPG (C8) and DAC (CC).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return {
        height: bytes.readUInt16BE(at + 5),
        width: bytes.readUInt16BE(at + 7),
      };
    }
    at += 2 + length;
  }
  return null;
}

function meOf(request: IncomingMessage, account: Account) {
  const state = profileOf(account.email);
  let pictureUrl: string | null = null;
  if (state.picture) {
    const link = randomBytes(16).toString("hex");
    pictureLinks.set(link, state.picture);
    pictureUrl = `http://${request.headers.host}/stub/pictures/${link}`;
  }
  return {
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    language: state.language,
    timeZone: "Europe/Oslo",
    timeZoneMode: "AUTO",
    pictureUrl,
    pendingEmail: null,
  };
}

/** The body as bytes, at most `max` + 1 of them. */
async function readBytes(
  request: IncomingMessage,
  max: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
    size += (chunk as Buffer).length;
    if (size > max) break;
  }
  return Buffer.concat(chunks);
}

const maxPictureBytes = 5 * 1024 * 1024;

/** True when it answered: a profile route, or the stub's own. */
async function answerProfile(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const route = `${request.method} ${request.url}`;

  // Not in the API: { email, language?, busyWrites?, pictureRefusals?,
  // silentWrites?, readFails?, pictureLate?, writeLate?, firstName?,
  // lastName? }, answering the log.
  if (route === "POST /stub/profile") {
    const body = await readBody(request);
    const state = profileOf(String(body.email));
    if (body.language === "nb" || body.language === "en") {
      state.language = body.language;
    }
    if (typeof body.busyWrites === "number") state.busyWrites = body.busyWrites;
    if (Array.isArray(body.pictureRefusals)) {
      state.pictureRefusals = body.pictureRefusals as (string | number)[];
    }
    if (typeof body.silentWrites === "number") {
      state.silentWrites = body.silentWrites;
    }
    if (typeof body.readFails === "boolean") state.readFails = body.readFails;
    if (typeof body.pictureLate === "number") {
      state.pictureLate = body.pictureLate;
    }
    if (typeof body.writeLate === "number") state.writeLate = body.writeLate;
    // Names as v1 may have stored them, broken rules and all.
    const account = accounts.get(String(body.email));
    if (account && typeof body.firstName === "string") {
      account.firstName = body.firstName;
    }
    if (account && typeof body.lastName === "string") {
      account.lastName = body.lastName;
    }
    const { language, patches, meReads, uploads } = state;
    json(response, 200, {
      language,
      patches,
      meReads,
      uploads,
      hasPicture: state.picture !== null,
    });
    return true;
  }

  if (request.method === "GET" && request.url?.startsWith("/stub/pictures/")) {
    const picture = pictureLinks.get(
      request.url.slice("/stub/pictures/".length),
    );
    if (!picture) return (response.writeHead(404).end(), true);
    response.writeHead(200, { "content-type": picture.contentType });
    response.end(picture.bytes);
    return true;
  }

  const routes = [
    "GET /api/v2/me",
    "PATCH /api/v2/me",
    "PUT /api/v2/me/picture",
    "DELETE /api/v2/me/picture",
  ];
  if (!routes.includes(route)) return false;
  const account = caller(request);
  if (account === "unauthorized") {
    return (fail(response, 401, "UNAUTHENTICATED"), true);
  }
  if (account.away) return (response.destroy(), true);
  const state = profileOf(account.email);

  if (route === "GET /api/v2/me") {
    state.meReads += 1;
    await new Promise((resolve) => setTimeout(resolve, account.late));
    if (state.readFails) {
      json(response, 500, { status: 500, error: "Internal Server Error" });
      return true;
    }
    json(response, 200, meOf(request, account));
    return true;
  }

  /** Made, and then not answered: as a connection lost on the way back. */
  const silent = () => {
    if (state.silentWrites <= 0) return false;
    state.silentWrites -= 1;
    response.destroy();
    return true;
  };

  if (route === "PATCH /api/v2/me") {
    let body: unknown;
    try {
      body = JSON.parse(await readText(request));
    } catch {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    state.patches.push(body);
    // Like MePatch.from: at least one of the three, nothing else.
    const fields = ["firstName", "lastName", "language"];
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    const values = body as Record<string, unknown>;
    const keys = Object.keys(values);
    if (keys.length === 0 || keys.some((key) => !fields.includes(key))) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    const first =
      "firstName" in values ? textLine(values.firstName, 100) : undefined;
    const last =
      "lastName" in values ? textLine(values.lastName, 100) : undefined;
    const language = values.language;
    if (
      first === null ||
      last === null ||
      ("language" in values && language !== "nb" && language !== "en")
    ) {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    if (state.busyWrites > 0) {
      state.busyWrites -= 1;
      return (fail(response, 409, "ACCOUNT_BUSY"), true);
    }
    await new Promise((resolve) => setTimeout(resolve, state.writeLate));
    if (first !== undefined) account.firstName = first;
    if (last !== undefined) account.lastName = last;
    if (language === "nb" || language === "en") state.language = language;
    if (silent()) return true;
    json(response, 200, meOf(request, account));
    return true;
  }

  if (route === "DELETE /api/v2/me/picture") {
    if (state.busyWrites > 0) {
      state.busyWrites -= 1;
      return (fail(response, 409, "ACCOUNT_BUSY"), true);
    }
    state.picture = null;
    if (silent()) return true;
    response.writeHead(204).end();
    return true;
  }

  // PUT /api/v2/me/picture: the body is the picture, as in the API.
  const type = request.headers["content-type"] ?? "";
  if (type.startsWith("multipart/") || type.includes("form-urlencoded")) {
    return (fail(response, 415, "UNSUPPORTED_MEDIA_TYPE"), true);
  }
  const bytes = await readBytes(request, maxPictureBytes);
  if (bytes.length > maxPictureBytes) {
    fail(response, 413, "PAYLOAD_TOO_LARGE", { maxBytes: maxPictureBytes });
    return true;
  }
  await new Promise((resolve) => setTimeout(resolve, state.pictureLate));
  const size = dimensionsOf(bytes);
  state.uploads.push({
    contentType: type,
    bytes: bytes.length,
    width: size?.width ?? null,
    height: size?.height ?? null,
  });
  const refusal = state.pictureRefusals.shift();
  if (typeof refusal === "string") {
    fail(response, 400, "VALIDATION_FAILED", {
      field: "picture",
      reason: refusal,
    });
    return true;
  }
  if (refusal === 408) return (fail(response, 408, "PICTURE_TOO_SLOW"), true);
  if (refusal === 413) {
    fail(response, 413, "PAYLOAD_TOO_LARGE", { maxBytes: maxPictureBytes });
    return true;
  }
  if (refusal === 503) {
    // The API's own 503 has a body; what is in front of it may send none.
    return (fail(response, 503, "PICTURE_BUSY"), true);
  }
  const contentType = sniffPicture(bytes);
  if (!contentType) {
    fail(response, 400, "VALIDATION_FAILED", {
      field: "picture",
      reason: "NOT_JPEG_OR_PNG",
    });
    return true;
  }
  if (state.busyWrites > 0) {
    state.busyWrites -= 1;
    return (fail(response, 409, "ACCOUNT_BUSY"), true);
  }
  state.picture = { bytes, contentType };
  if (silent()) return true;
  json(response, 200, meOf(request, account));
  return true;
}

// The reset links (AuthV2Controller's forgot-password, v1's reset-password in
// PasswordController), with the mails that would have been sent and knobs of
// their own: `POST /stub/reset`.

type ResetLink = { email: string; expiresAt: number };

const resetLinks = new Map<string, ResetLink>();
const resetState = {
  /** Every forgot-password request that was answered 204, for any address. */
  requests: [] as string[],
  /** The mails: one per request for an address with an account. */
  mails: [] as { email: string; token: string }[],
  /** The accounts whose reset links fail with 500 (the API's own fault). */
  resetFailsFor: new Set<string>(),
  /** How many reset-password requests came with each account's links. */
  resetAttempts: new Map<string, number>(),
};

/** True when it answered: a reset route, or the stub's own. */
async function answerPasswordReset(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const route = `${request.method} ${request.url}`;

  // Not in the API: { email, resetFails?, expire? }, answering what was asked
  // for that address and the mails sent to it, with their tokens, as a mail
  // catcher would show them. Forgot-password fails for the addresses that make
  // the API fail (`misbehave`).
  if (route === "POST /stub/reset") {
    const body = await readBody(request);
    const email = String(body.email);
    if (body.resetFails === true) resetState.resetFailsFor.add(email);
    if (body.resetFails === false) resetState.resetFailsFor.delete(email);
    if (body.expire === true) {
      for (const link of resetLinks.values()) {
        if (link.email === email) link.expiresAt = Date.now() - 1;
      }
    }
    const mine = ({ email: to }: { email: string }) => to === email;
    json(response, 200, {
      requests: resetState.requests.filter((to) => to === email).length,
      tokens: resetState.mails.filter(mine).map(({ token }) => token),
      resetAttempts: resetState.resetAttempts.get(email) ?? 0,
    });
    return true;
  }

  // Like the API: 204 for every address, with or without an account. The
  // mail goes to an account only, with a link that replaces the one before.
  if (route === "POST /api/v2/auth/forgot-password") {
    const body = await stringFields(request, ["email"]);
    const email = body && textLine(body.email, 254);
    if (!email) return (fail(response, 400, "VALIDATION_FAILED"), true);
    if (await misbehave(email, response)) return true;
    resetState.requests.push(email);
    if (accounts.has(email)) {
      for (const [token, link] of resetLinks) {
        if (link.email === email) resetLinks.delete(token);
      }
      const token = randomUUID();
      resetLinks.set(token, { email, expiresAt: Date.now() + day * 1000 });
      resetState.mails.push({ email, token });
    }
    response.writeHead(204).end();
    return true;
  }

  // Like v1's: { token, newPassword }; no rules but "not the one you have".
  // Every session of the account ends. The 200 is a sentence that says it is
  // JSON, as the API's is.
  if (route === "POST /api/user/reset-password") {
    let body: Record<string, unknown>;
    try {
      body = await readBody(request);
    } catch {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    const { token, newPassword } = body;
    if (typeof token !== "string" || typeof newPassword !== "string") {
      return (fail(response, 400, "VALIDATION_FAILED"), true);
    }
    const link = resetLinks.get(token);
    if (link) {
      const { resetAttempts } = resetState;
      resetAttempts.set(link.email, (resetAttempts.get(link.email) ?? 0) + 1);
      if (resetState.resetFailsFor.has(link.email)) {
        return (fail(response, 500, "INTERNAL_ERROR"), true);
      }
    }
    const account = link && accounts.get(link.email);
    if (!link || !account) {
      return (fail(response, 400, "INVALID_RESET_TOKEN"), true);
    }
    if (account.password === newPassword) {
      return (fail(response, 400, "PASSWORD_UNCHANGED"), true);
    }
    if (link.expiresAt <= Date.now()) {
      return (fail(response, 400, "INVALID_RESET_TOKEN"), true);
    }
    account.password = newPassword;
    account.refreshToken = undefined;
    resetLinks.delete(token);
    response.writeHead(200, { "content-type": "application/json" });
    response.end("Your password has been successfully reset.");
    return true;
  }
  return false;
}

async function answer(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const route = `${request.method} ${request.url}`;

  if (route === "GET /api/user/basic") {
    const token = request.headers.authorization?.replace(/^Bearer /, "");
    const account = accessTokens.get(token ?? "");
    if (!account) return refuse(response);
    if (account.away) return void response.destroy();
    await new Promise((resolve) => setTimeout(resolve, account.late));
    return json(response, 200, {
      ...userOf(account),
      locale: "en",
      updatedAt: "2026-01-01T00:00:00Z",
    });
  }

  // Like the API (SearchV2Controller): the query is checked, then the gate
  // (429 SEARCH_BUSY), then the search (503 SEARCH_UNAVAILABLE past its time).
  const url = new URL(request.url ?? "/", "http://stub");
  if (request.method === "GET" && url.pathname === "/api/v2/search") {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const query = searchQueryOf(url);
    if (!query) return fail(response, 400, "VALIDATION_FAILED");
    if (account.searchBusy > 0) {
      account.searchBusy -= 1;
      return fail(response, 429, "SEARCH_BUSY");
    }
    // One search per user at a time, also when the caller is gone.
    if (account.searching) return fail(response, 429, "SEARCH_BUSY");
    if (account.searchUnavailable) {
      return fail(response, 503, "SEARCH_UNAVAILABLE");
    }
    if (account.searchLate?.q === query.q) {
      const { ms } = account.searchLate;
      account.searching = true;
      await new Promise((resolve) => setTimeout(resolve, ms));
      account.searching = false;
    }
    return json(response, 200, searchHits(account, query.q, query.limit));
  }

  // Not in the API. How long the account's next reads of its tags take:
  // { email, ms }.
  if (`${request.method} ${request.url}` === "POST /stub/tags-late") {
    const body = await readBody(request);
    tagsLate.set(String(body.email), Number(body.ms) || 0);
    return json(response, 200, {});
  }

  // Like the API (TagV2Service): every tag of the user's, also one on no task,
  // by name ignoring case, with how many tasks have each.
  if (request.method === "GET" && url.pathname === "/api/v2/tags") {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const late = tagsLate.get(account.email) ?? 0;
    if (late > 0) await new Promise((resolve) => setTimeout(resolve, late));
    if (tagReadsFail.get(account.email)) {
      return fail(response, 500, "INTERNAL_ERROR");
    }
    return json(
      response,
      200,
      account.tags
        .map((tag) => tagSummaryOf(account, tag))
        .sort(
          (a, b) =>
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
            (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
        ),
    );
  }

  // Not in the API, which makes tags only on a task. Gives the account these
  // tags, on no task, takes away the ones in `remove` (as a delete in another
  // tab would), and makes the reads of its tags fail or work again:
  // { email, tags?: [{ name, color? }], remove?: [name], readFails? }.
  if (`${request.method} ${request.url}` === "POST /stub/tags") {
    const body = await readBody(request);
    const account = accounts.get(String(body.email));
    if (!account) return refuse(response);
    for (const { name, color } of (body.tags ?? []) as {
      name: string;
      color?: string;
    }[]) {
      const { id } = tagFor(account, name);
      account.tags.find((tag) => tag.id === id)!.color = color ?? null;
    }
    for (const name of (body.remove ?? []) as string[]) {
      const tag = account.tags.find((one) => one.name === name);
      if (!tag) continue;
      account.tags = account.tags.filter((one) => one !== tag);
      for (const card of cardsOf(account)) {
        card.tags = card.tags.filter(({ id }) => id !== tag.id);
      }
    }
    if (typeof body.readFails === "boolean") {
      tagReadsFail.set(account.email, body.readFails);
    }
    return json(response, 200, account.tags);
  }

  // Not in the API. The account's next tag writes fail ({ email, fail:
  // ["TAG_BUSY" | "INTERNAL_ERROR" | "away"], ms? }); answers the writes sent.
  if (`${request.method} ${request.url}` === "POST /stub/tag-writes") {
    const body = await readBody(request);
    const writes = tagWritesOf(String(body.email));
    if (Array.isArray(body.fail)) writes.fail = body.fail.map(String);
    if (typeof body.ms === "number") writes.ms = body.ms;
    return json(response, 200, { sent: writes.sent });
  }

  // Like the API (TagsV2Controller): rename and recolour, or delete, one of
  // the user's own tags. Another user's is not found.
  const tagPath = /^\/api\/v2\/tags\/([^/?]+)$/.exec(url.pathname);
  if (tagPath && (request.method === "PATCH" || request.method === "DELETE")) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const writes = tagWritesOf(account.email);
    const text = request.method === "PATCH" ? await readText(request) : "";
    let body: unknown = null;
    if (request.method === "PATCH") {
      try {
        body = JSON.parse(text);
      } catch {
        return fail(response, 400, "VALIDATION_FAILED");
      }
    }
    writes.sent.push({ method: request.method, tagId: tagPath[1], body });
    if (writes.ms > 0)
      await new Promise((resolve) => setTimeout(resolve, writes.ms));
    const planned = writes.fail.shift();
    if (planned === "away") return void response.destroy();
    if (planned === "TAG_BUSY") return fail(response, 409, "TAG_BUSY");
    if (planned) return fail(response, 500, planned);
    const tagId = /^[1-9]\d*$/.test(tagPath[1]) ? Number(tagPath[1]) : 0;
    const tag = account.tags.find(({ id }) => id === tagId);
    if (request.method === "DELETE") {
      if (!tag) return fail(response, 404, "NOT_FOUND");
      account.tags = account.tags.filter((one) => one !== tag);
      for (const card of cardsOf(account)) {
        card.tags = card.tags.filter(({ id }) => id !== tag.id);
      }
      response.writeHead(204).end();
      return;
    }
    // Like TagPatch.from: only `name` and `color`; `{}` changes nothing and
    // answers the tag as it is.
    const patch =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;
    const has = (field: string) =>
      patch !== null && Object.hasOwn(patch, field);
    const name = has("name") ? textLine(patch!.name, 255) : undefined;
    const valid =
      patch !== null &&
      Object.keys(patch).every((field) => ["name", "color"].includes(field)) &&
      name !== null &&
      (!has("color") ||
        patch.color === null ||
        tagTones.includes(patch.color as string));
    if (!valid) return fail(response, 400, "VALIDATION_FAILED");
    if (!tag) return fail(response, 404, "NOT_FOUND");
    if (
      name !== undefined &&
      account.tags.some(
        (one) => one !== tag && one.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      return fail(response, 409, "TAG_NAME_TAKEN");
    }
    if (name !== undefined) {
      tag.name = name;
      for (const card of cardsOf(account)) {
        for (const one of card.tags) if (one.id === tag.id) one.name = name;
      }
    }
    if (has("color")) tag.color = patch!.color as string | null;
    return json(response, 200, tagSummaryOf(account, tag));
  }

  if (await answerChecklist(request, response)) return;
  if (await answerTimeZone(request, response)) return;
  if (await answerSessions(request, response)) return;
  if (await answerProfile(request, response)) return;
  if (await answerPasswordReset(request, response)) return;

  const boardPath = /^\/api\/v2\/boards(?:\/(\d+))?$/.exec(request.url ?? "");
  if (request.method === "GET" && boardPath) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    if (!boardPath[1])
      return json(response, 200, account.boards.map(summaryOf));
    const board = account.boards.find(({ id }) => id === Number(boardPath[1]));
    return board
      ? json(response, 200, boardOf(account, board))
      : fail(response, 404, "NOT_FOUND");
  }

  // Like the API: the place is a status and an index in its column counted
  // without the card; the version must be the board's (409 BOARD_CHANGED, with
  // the board as it is).
  const movePath = /^\/api\/v2\/boards\/(\d+)\/cards\/(\d+)\/position$/.exec(
    request.url ?? "",
  );
  if (request.method === "PUT" && movePath) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const board = account.boards.find(({ id }) => id === Number(movePath[1]));
    const cardId = Number(movePath[2]);
    const from = board
      ? [...board.columns.values()].find((cards) =>
          cards.some(({ id }) => id === cardId),
        )
      : undefined;
    if (!board || !from) return fail(response, 404, "NOT_FOUND");
    const { statusId, index, version } = await readBody(request);
    if (account.heldMoves > 0) {
      account.heldMoves -= 1;
      return fail(response, 409, "BOARD_CHANGED", boardOf(account, board));
    }
    if (version !== board.version) {
      return fail(response, 409, "BOARD_CHANGED", boardOf(account, board));
    }
    const to = board.columns.get(Number(statusId));
    const others = (to ?? []).filter(({ id }) => id !== cardId);
    if (
      !to ||
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > others.length
    ) {
      return fail(response, 400, "INVALID_INPUT");
    }
    const card = from.splice(
      from.findIndex(({ id }) => id === cardId),
      1,
    )[0];
    others.splice(index, 0, card);
    board.columns.set(Number(statusId), others);
    board.version += 1;
    return json(response, 200, boardOf(account, board));
  }

  // Like the API (TaskDto): one of the caller's tasks, with its checklist and
  // the names of its files. Another user's task is a 404, like one that does
  // not exist; so is an id that cannot be one.
  const taskPath = /^\/api\/v2\/tasks\/([^/?]+)$/.exec(request.url ?? "");
  if (request.method === "GET" && taskPath) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    if (account.taskReadFails) return fail(response, 500, "INTERNAL_ERROR");
    const taskId = /^[1-9]\d*$/.test(taskPath[1]) ? Number(taskPath[1]) : 0;
    for (const board of account.boards) {
      for (const [statusId, cards] of board.columns) {
        const card = cards.find(({ id }) => id === taskId);
        if (card) return json(response, 200, taskOf(account, card, statusId));
      }
    }
    return fail(response, 404, "NOT_FOUND");
  }

  // Like the API (TaskPatch): only the fields that are there change; `null`
  // removes the due date, the priority or the assignee. A body that is not
  // exactly a patch is a 400 and changes nothing; over 256 KB a 413.
  if (request.method === "PATCH" && taskPath) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const text = await readText(request);
    if (
      Buffer.byteLength(text) > taskPatchMaxBytes ||
      account.tooLargePatches > 0
    ) {
      account.tooLargePatches = Math.max(0, account.tooLargePatches - 1);
      return fail(response, 413, "PAYLOAD_TOO_LARGE", {
        maxBytes: taskPatchMaxBytes,
      });
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(response, 400, "VALIDATION_FAILED");
    }
    account.patches.push(body);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return fail(response, 400, "VALIDATION_FAILED");
    }
    const patch = body as Record<string, unknown>;
    const has = (field: string) => Object.hasOwn(patch, field);
    const title = has("title") ? textLine(patch.title, 255) : undefined;
    const tags = has("tags")
      ? Array.isArray(patch.tags) && patch.tags.length <= 30
        ? patch.tags.map((name) => textLine(name, 255))
        : null
      : undefined;
    const valid =
      Object.keys(patch).every((field) => patchFields.includes(field)) &&
      title !== null &&
      (!has("dueDate") || patch.dueDate === null || isDueDay(patch.dueDate)) &&
      (!has("priority") ||
        patch.priority === null ||
        ["LOW", "MEDIUM", "HIGH"].includes(patch.priority as string)) &&
      (!has("assigneeId") ||
        patch.assigneeId === null ||
        (typeof patch.assigneeId === "number" &&
          Number.isInteger(patch.assigneeId) &&
          patch.assigneeId > 0)) &&
      (!has("content") ||
        patch.content === null ||
        (typeof patch.content === "string" &&
          Array.from(patch.content).length <= 100_000 &&
          !/<(img|image)[\t\n\f\r />]/i.test(patch.content))) &&
      // Only to remove, and only with a new text.
      (!has("description") || (patch.description === null && has("content"))) &&
      (tags === undefined || (tags !== null && !tags.includes(null)));
    if (!valid) return fail(response, 400, "VALIDATION_FAILED");
    const taskId = /^[1-9]\d*$/.test(taskPath[1]) ? Number(taskPath[1]) : 0;
    let found: { card: StubCard; statusId: number } | undefined;
    for (const board of account.boards) {
      for (const [statusId, cards] of board.columns) {
        const card = cards.find(({ id }) => id === taskId);
        if (card) found = { card, statusId };
      }
    }
    if (!found) return fail(response, 404, "NOT_FOUND");
    if (
      has("assigneeId") &&
      patch.assigneeId !== null &&
      patch.assigneeId !== account.id
    ) {
      return fail(response, 400, "ASSIGNEE_NOT_ALLOWED");
    }
    if (account.busyPatches > 0) {
      account.busyPatches -= 1;
      return fail(response, 409, "TASK_BUSY");
    }
    const { card } = found;
    if (title !== undefined) card.title = title;
    if (has("dueDate")) card.dueDate = patch.dueDate as string | null;
    if (has("priority")) card.priority = patch.priority as StubCard["priority"];
    if (has("assigneeId")) card.assigneeId = patch.assigneeId as number | null;
    if (has("content")) {
      const content = patch.content as string | null;
      card.content = content?.trim() ? content : null;
    }
    if (has("description")) card.description = null;
    if (tags) {
      const seen = new Set<string>();
      card.tags = (tags as string[])
        .filter((name) => {
          const key = name.toLowerCase();
          return !seen.has(key) && seen.add(key);
        })
        .map((name) => tagFor(account, name));
    }
    return json(response, 200, taskOf(account, card, found.statusId));
  }

  // Not in the API. Moves the board's version on, as a move made elsewhere
  // would: { email, boardId }.
  if (route === "POST /stub/board/bump") {
    const body = await readBody(request);
    const account = accounts.get(String(body.email));
    const board = account?.boards.find(({ id }) => id === body.boardId);
    if (!account || !board) return refuse(response);
    board.version += 1;
    return json(response, 200, boardOf(account, board));
  }

  // Like the API (contract DRAFT 4, "PR 2: create a task"): first the body's
  // shape, then the board (404 when not the caller's), then the status, the
  // assignee and the index. No version is needed; the board's goes up by one.
  if (route === "POST /api/v2/tasks") {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    const body = await readBody(request);
    const fields = ["boardId", "statusId", "title", "index", "dueDate"];
    const isId = (value: unknown) =>
      typeof value === "number" && Number.isInteger(value) && value > 0;
    const raw = typeof body.title === "string" ? body.title : "";
    const title = raw.trim();
    // In code points, as the API counts them.
    const length = Array.from(title).length;
    const shaped =
      Object.keys(body).every((key) =>
        [...fields, "assigneeId"].includes(key),
      ) &&
      isId(body.boardId) &&
      isId(body.statusId) &&
      length >= 1 &&
      length <= 255 &&
      // Before it is trimmed, as the API checks: " x\t" is refused.
      !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(raw) &&
      !/[\ud800-\udfff]/u.test(raw) &&
      (!("index" in body) ||
        (typeof body.index === "number" &&
          Number.isInteger(body.index) &&
          body.index >= 0)) &&
      (body.dueDate === undefined ||
        body.dueDate === null ||
        (typeof body.dueDate === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate))) &&
      (body.assigneeId === undefined ||
        body.assigneeId === null ||
        isId(body.assigneeId));
    if (!shaped) return fail(response, 400, "VALIDATION_FAILED");
    const board = account.boards.find(({ id }) => id === body.boardId);
    if (!board) return fail(response, 404, "NOT_FOUND");
    if (account.heldCreates > 0) {
      account.heldCreates -= 1;
      return fail(response, 409, "BOARD_CHANGED", boardOf(account, board));
    }
    const column = board.columns.get(Number(body.statusId));
    if (!column) return fail(response, 400, "VALIDATION_FAILED");
    const assigneeId = (body.assigneeId as number | null | undefined) ?? null;
    if (assigneeId !== null && assigneeId !== account.id) {
      return fail(response, 400, "ASSIGNEE_NOT_ALLOWED");
    }
    const index = "index" in body ? Number(body.index) : column.length;
    if (index > column.length) return fail(response, 400, "VALIDATION_FAILED");
    const card: StubCard = {
      id: nextId(),
      title,
      priority: "MEDIUM",
      dueDate: (body.dueDate as string | null | undefined) ?? null,
      tags: [],
      commentCount: 0,
      attachmentCount: 0,
      checklist: { done: 0, total: 0 },
      assigneeId,
      description: null,
      content: null,
      checklistItems: [],
      attachments: [],
    };
    column.splice(index, 0, card);
    board.version += 1;
    // The app reads neither: a fixed time will do.
    const now = "2026-12-09T10:15:30.123Z";
    const { tags, commentCount, checklist, assignee, ...rest } = cardOf(
      account,
      card,
    );
    response.setHeader("location", `/api/v2/tasks/${card.id}`);
    return json(response, 201, {
      task: {
        id: rest.id,
        title: rest.title,
        description: null,
        content: null,
        statusId: Number(body.statusId),
        priority: rest.priority,
        dueDate: rest.dueDate,
        tags,
        boardIds: [board.id],
        commentCount,
        attachments: [],
        assignee,
        checklist: { ...checklist, items: [] },
        createdAt: now,
        updatedAt: now,
      },
      board: boardOf(account, board),
    });
  }

  if (request.method !== "POST") return refuse(response);
  const body = await readBody(request);

  if (route === "POST /api/auth/refresh") {
    const account = [...accounts.values()].find(
      ({ refreshToken }) => refreshToken && refreshToken === body.refreshToken,
    );
    if (!account) return refuse(response);
    if (account.away) return void response.destroy();
    account.refreshes += 1;
    return openSession(response, account);
  }

  // Not in the API. For the tests alone, which ask about one account each.
  if (route === "POST /stub/account") {
    const account = accounts.get(String(body.email));
    if (!account) return refuse(response);
    if (typeof body.away === "boolean") account.away = body.away;
    if (typeof body.late === "number") account.late = body.late;
    // As the API does when the board is held by another change for too long.
    if (typeof body.heldCreates === "number") {
      account.heldCreates = body.heldCreates;
    }
    if (typeof body.taskReadFails === "boolean") {
      account.taskReadFails = body.taskReadFails;
    }
    if (typeof body.searchBusy === "number") {
      account.searchBusy = body.searchBusy;
    }
    if (typeof body.searchUnavailable === "boolean") {
      account.searchUnavailable = body.searchUnavailable;
    }
    if (body.searchLate === null || typeof body.searchLate === "object") {
      const late = body.searchLate as { q?: unknown; ms?: unknown } | null;
      account.searchLate =
        late && typeof late.q === "string" && typeof late.ms === "number"
          ? { q: late.q, ms: late.ms }
          : null;
    }
    // As the API does for a task patch over 256 KB (413).
    if (typeof body.tooLargePatches === "number") {
      account.tooLargePatches = body.tooLargePatches;
    }
    // As the API does when another write holds the task (TASK_BUSY), or the
    // board (BOARD_CHANGED on a move), for too long.
    if (typeof body.busyPatches === "number") {
      account.busyPatches = body.busyPatches;
    }
    if (typeof body.heldMoves === "number") account.heldMoves = body.heldMoves;
    return json(response, 200, { refreshes: account.refreshes });
  }

  // Not in the API. Puts a card on another of the account's boards too, in the
  // same status, at the bottom, as the old app could: { email, cardId, boardId }.
  if (route === "POST /stub/card/also-on") {
    const account = accounts.get(String(body.email));
    const board = account?.boards.find(({ id }) => id === body.boardId);
    let found: { card: StubCard; statusId: number } | undefined;
    for (const other of account?.boards ?? []) {
      for (const [statusId, cards] of other.columns) {
        const card = cards.find(({ id }) => id === body.cardId);
        if (card) found = { card, statusId };
      }
    }
    if (!account || !board || !found) return refuse(response);
    board.columns.get(found.statusId)!.push(found.card);
    board.version += 1;
    return json(response, 200, boardOf(account, board));
  }

  // Not in the API. The bodies of the account's task patches, as sent.
  if (route === "POST /stub/patches") {
    const account = accounts.get(String(body.email));
    if (!account) return refuse(response);
    return json(response, 200, { patches: account.patches });
  }

  // Not in the API, which has no way to make a board yet. Adds one, with cards
  // in the statuses named by their code: { email, name, cards: [{ status,
  // title, priority?, dueDate?, tags?, commentCount?, attachmentCount?,
  // checklist?: { done, total }, assigned?: true (to the board's owner),
  // description?, content?, checklistItems?: [{ text, done }],
  // attachments?: [{ fileName, mimeType, size }] }] }. Items and attachments
  // given win over the counts.
  if (route === "POST /stub/board") {
    const account = accounts.get(String(body.email));
    if (!account || typeof body.name !== "string") return refuse(response);
    const board = newBoard(body.name, false);
    const codes = new Map([...statuses].map(([id, code]) => [code, id]));
    type Input = Omit<
      Partial<StubCard>,
      "tags" | "assigneeId" | "checklistItems" | "attachments"
    > & {
      status: string;
      tags?: string[];
      assigned?: boolean;
      checklistItems?: { text: string; done: boolean }[];
      attachments?: Omit<StubCard["attachments"][number], "id">[];
    };
    const cards = (Array.isArray(body.cards) ? body.cards : []) as Input[];
    for (const card of cards) {
      const statusId = codes.get(card.status);
      if (!statusId) return refuse(response);
      // Without items, as many as the counts say, the first ones done.
      const counts = card.checklist ?? { done: 0, total: 0 };
      const items =
        card.checklistItems ??
        Array.from({ length: counts.total }, (_, index) => ({
          text: `Item ${index + 1}`,
          done: index < counts.done,
        }));
      const attachments = (card.attachments ?? []).map((file) => ({
        id: nextId(),
        ...file,
      }));
      board.columns.get(statusId)!.push({
        id: nextId(),
        title: String(card.title),
        priority: card.priority ?? null,
        dueDate: card.dueDate ?? null,
        tags: (card.tags ?? []).map((name) => tagFor(account, name)),
        commentCount: card.commentCount ?? 0,
        attachmentCount: card.attachments
          ? attachments.length
          : (card.attachmentCount ?? 0),
        checklist: {
          done: items.filter(({ done }) => done).length,
          total: items.length,
        },
        assigneeId: card.assigned ? account.id : null,
        description: card.description ?? null,
        content: card.content ?? null,
        checklistItems: items.map((item) => ({ id: nextId(), ...item })),
        attachments,
      });
    }
    account.boards.push(board);
    return json(response, 200, boardOf(account, board));
  }

  const { email, password } = body;
  if (typeof email !== "string" || typeof password !== "string") {
    return refuse(response);
  }
  if (await misbehave(email, response)) return;

  if (route === "POST /api/auth/sign-in") {
    const account = accounts.get(email);
    return account?.password === password
      ? openSession(response, account)
      : refuse(response);
  }

  if (route === "POST /api/auth/sign-up") {
    const complete = signUpFields.every(
      (field) => typeof body[field] === "string" && body[field] !== "",
    );
    if (!complete || accounts.has(email)) return refuse(response);
    const account: Account = {
      id: accounts.size + 1,
      email,
      password,
      firstName: String(body.firstName),
      lastName: String(body.lastName),
      refreshes: 0,
      away: false,
      late: 0,
      heldCreates: 0,
      taskReadFails: false,
      searchBusy: 0,
      searchUnavailable: false,
      searchLate: null,
      searching: false,
      busyPatches: 0,
      tooLargePatches: 0,
      heldMoves: 0,
      patches: [],
      tags: [],
      // The API makes one on sign-up. Not for an address that starts with
      // "boardless", for a test of a user without boards.
      boards: email.startsWith("boardless-") ? [] : [newBoard("Default", true)],
    };
    accounts.set(email, account);
    return openSession(response, account);
  }

  refuse(response);
}

const port = Number(process.argv[2]);
if (!port) throw new Error("Usage: node e2e/support/stub-api.mts <port>");

createServer((request, response) => {
  answer(request, response).catch(() => refuse(response));
}).listen(port, "127.0.0.1");
