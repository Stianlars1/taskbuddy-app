import { randomBytes } from "node:crypto";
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
};

type StubCard = {
  id: number;
  title: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | null;
  dueDate: string | null;
  tags: { id: number; name: string }[];
  commentCount: number;
  attachmentCount: number;
};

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

const summaryOf = (board: StubBoard) => ({
  id: board.id,
  name: board.name,
  isDefault: board.isDefault,
  taskCount: [...board.columns.values()].reduce(
    (n, cards) => n + cards.length,
    0,
  ),
});

const boardOf = (board: StubBoard) => ({
  id: board.id,
  name: board.name,
  isDefault: board.isDefault,
  version: board.version,
  columns: [...board.columns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([statusId, cards]) => ({
      statusId,
      code: statuses.get(statusId),
      name: statuses.get(statusId),
      cards,
    })),
});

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

async function readBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  const body: unknown = JSON.parse(text);
  return typeof body === "object" && body !== null ? { ...body } : {};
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

  const boardPath = /^\/api\/v2\/boards(?:\/(\d+))?$/.exec(request.url ?? "");
  if (request.method === "GET" && boardPath) {
    const account = caller(request);
    if (account === "unauthorized") return fail(response, 401, "UNAUTHORIZED");
    if (account.away) return void response.destroy();
    if (!boardPath[1])
      return json(response, 200, account.boards.map(summaryOf));
    const board = account.boards.find(({ id }) => id === Number(boardPath[1]));
    return board
      ? json(response, 200, boardOf(board))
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
    if (version !== board.version) {
      return fail(response, 409, "BOARD_CHANGED", boardOf(board));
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
    return json(response, 200, boardOf(board));
  }

  // Not in the API. Moves the board's version on, as a move made elsewhere
  // would: { email, boardId }.
  if (route === "POST /stub/board/bump") {
    const body = await readBody(request);
    const board = accounts
      .get(String(body.email))
      ?.boards.find(({ id }) => id === body.boardId);
    if (!board) return refuse(response);
    board.version += 1;
    return json(response, 200, boardOf(board));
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
    return json(response, 200, { refreshes: account.refreshes });
  }

  // Not in the API, which has no way to make a board yet. Adds one, with cards
  // in the statuses named by their code: { email, name, cards: [{ status,
  // title, priority?, dueDate?, tags?, commentCount?, attachmentCount? }] }.
  if (route === "POST /stub/board") {
    const account = accounts.get(String(body.email));
    if (!account || typeof body.name !== "string") return refuse(response);
    const board = newBoard(body.name, false);
    const codes = new Map([...statuses].map(([id, code]) => [code, id]));
    type Input = Omit<Partial<StubCard>, "tags"> & {
      status: string;
      tags?: string[];
    };
    const cards = (Array.isArray(body.cards) ? body.cards : []) as Input[];
    for (const card of cards) {
      const statusId = codes.get(card.status);
      if (!statusId) return refuse(response);
      board.columns.get(statusId)!.push({
        id: nextId(),
        title: String(card.title),
        priority: card.priority ?? null,
        dueDate: card.dueDate ?? null,
        tags: (card.tags ?? []).map((name) => ({ id: nextId(), name })),
        commentCount: card.commentCount ?? 0,
        attachmentCount: card.attachmentCount ?? 0,
      });
    }
    account.boards.push(board);
    return json(response, 200, boardOf(board));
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
