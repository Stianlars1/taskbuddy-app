import { type APIRequestContext, expect, test as base } from "@playwright/test";

import { newAccount } from "../e2e/support/account";
import { addDays, todayIn } from "../src/lib/date/calendar";

// The user's time zone against a real taskbuddy-api (APP-6): the browser's
// zone reaches the API, and the board counts today in it, or in a zone the
// user picked. Kiritimati (UTC+14) and Pago Pago (UTC-11) never share a day.

const test = base.extend<{ apiURL: string }>({
  apiURL: ["", { option: true }],
});

const kiritimati = "Pacific/Kiritimati";
const pagoPago = "Pacific/Pago_Pago";

type Session = { accessToken?: string; data?: { accessToken: string } };
type Board = { id: number; columns: { statusId: number; code: string }[] };

async function call<T>(
  request: APIRequestContext,
  url: string,
  init: Parameters<APIRequestContext["fetch"]>[1] = {},
): Promise<T> {
  const response = await request.fetch(url, init);
  expect(response.ok(), `${init.method ?? "GET"} ${url}`).toBe(true);
  return (await response.json()) as T;
}

test.use({ timezoneId: kiritimati });

test("the browser's zone reaches the API, and a picked zone wins", async ({
  page,
  request,
  apiURL,
}) => {
  const account = newAccount("zone");
  const session = await call<Session>(request, `${apiURL}/api/auth/sign-up`, {
    method: "POST",
    data: {
      ...account,
      username: account.email,
      displayName: `${account.firstName} ${account.lastName}`,
    },
  });
  const headers = {
    authorization: `Bearer ${session.accessToken ?? session.data?.accessToken}`,
  };
  const [{ id: boardId }] = await call<{ id: number }[]>(
    request,
    `${apiURL}/api/v2/boards`,
    { headers },
  );
  const board = await call<Board>(
    request,
    `${apiURL}/api/v2/boards/${boardId}`,
    { headers },
  );
  const created = board.columns.find(({ code }) => code === "CREATED")!;
  // Due today in Kiritimati; Pago Pago's today is one or two days before.
  const day = todayIn(kiritimati);
  const made = await request.post(`${apiURL}/api/v2/tasks`, {
    headers,
    data: { boardId, statusId: created.statusId, title: "Ring" },
  });
  expect(made.status()).toBe(201);
  const { task } = (await made.json()) as { task: { id: number } };
  const patched = await request.patch(`${apiURL}/api/v2/tasks/${task.id}`, {
    headers,
    data: { dueDate: day },
  });
  expect(patched.ok()).toBe(true);
  expect(todayIn(pagoPago) < day).toBe(true);
  expect(addDays(todayIn(pagoPago), 2) >= day).toBe(true);

  // Before any report the API has no zone of the browser's.
  expect(
    await call(request, `${apiURL}/api/v2/time-zone`, { headers }),
  ).toEqual({ timeZone: "UTC", timeZoneMode: "AUTO" });

  await page.goto("/en/sign-in");
  await page.getByRole("textbox", { name: "E-mail" }).fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/en");
  await page.goto(`/en/boards/${boardId}`);
  const card = page.getByRole("button", { name: "Ring", exact: true });
  await expect(card).toContainText("Due today");
  await expect
    .poll(() => call(request, `${apiURL}/api/v2/time-zone`, { headers }))
    .toEqual({ timeZone: kiritimati, timeZoneMode: "AUTO" });

  // The user picks Pago Pago (the settings page of phase 5, or the old app).
  expect(
    await call(request, `${apiURL}/api/v2/time-zone`, {
      method: "PUT",
      headers,
      data: { timeZoneMode: "MANUAL", timeZone: pagoPago },
    }),
  ).toEqual({ timeZone: pagoPago, timeZoneMode: "MANUAL" });
  // The next page load learns it from the report's answer.
  await page.reload();
  await expect(card).not.toContainText(/Overdue|today/);
  await expect(card).toContainText("Due ");
  expect(
    await call(request, `${apiURL}/api/v2/time-zone`, { headers }),
  ).toEqual({ timeZone: pagoPago, timeZoneMode: "MANUAL" });
});
