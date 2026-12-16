// @vitest-environment node
import { redirect } from "next/navigation";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/server/api/errors";

import { SidebarUser } from "./app-sidebar";
import type { UserMenuTexts } from "./user-menu";

const getCurrentMe = vi.hoisted(() => vi.fn());
vi.mock("@/server/session/current-user", () => ({ getCurrentMe }));

const texts: UserMenuTexts = {
  account: "Account",
  language: "Language",
  settings: "Settings",
  signOut: "Logout",
  theme: { trigger: "Theme", light: "Light", dark: "Dark", system: "System" },
};
const log = vi.spyOn(console, "error");

beforeEach(() => {
  getCurrentMe.mockReset();
  log.mockReset();
});
afterEach(() => {
  expect(getCurrentMe).toHaveBeenCalledTimes(1);
});

it("passes the name, the address, the initials and the signed picture on", async () => {
  const pictureUrl = `https://storage.example/1.png?sig=${Math.random()}`;
  getCurrentMe.mockResolvedValueOnce({
    email: "kari@example.test",
    firstName: "Kari",
    lastName: "Nordmann",
    language: "nb",
    pictureUrl,
    pendingEmail: null,
  });
  const { props } = await SidebarUser({ texts });
  expect(props.user).toEqual({
    name: "Kari Nordmann",
    email: "kari@example.test",
    initials: "KN",
    picture: pictureUrl,
  });
  expect(log).not.toHaveBeenCalled();
});

it("passes no picture when the account has none", async () => {
  getCurrentMe.mockResolvedValueOnce({
    email: "kari@example.test",
    firstName: "",
    lastName: "",
    language: "en",
    pictureUrl: null,
    pendingEmail: null,
  });
  const { props } = await SidebarUser({ texts });
  expect(props.user).toMatchObject({ initials: "K", picture: null });
});

// The menu hides the fault from the user, so the log must have it: on a page
// that asks for no user itself, nothing else says that the API is away.
it.each([
  [
    new ApiError("network", {
      cause: new TypeError("fetch failed", {
        cause: new Error("getaddrinfo ENOTFOUND api.example"),
      }),
    }),
    "API call failed: network",
  ],
  [
    new ApiError("invalid_response", { status: 200 }),
    "API call failed: invalid_response (HTTP 200)",
  ],
  [
    new ApiError("refused", {
      status: 429,
      serverMessage: "Too many calls for kari@example.test",
    }),
    "API call failed: refused (HTTP 429)",
  ],
])(
  "shows the menu without the user, and logs one line with no more than the kind: %s",
  async (error, said) => {
    getCurrentMe.mockRejectedValueOnce(error);
    const { props } = await SidebarUser({ texts });
    expect(props.user).toBeNull();
    expect(log.mock.calls).toEqual([
      [`The sidebar is shown without the user. ${said}`],
    ]);
  },
);

it("lets the way to sign-in through, and logs nothing", async () => {
  getCurrentMe.mockImplementationOnce(async () => redirect("/en/sign-in"));
  await expect(SidebarUser({ texts })).rejects.toMatchObject({
    digest: expect.stringContaining("/en/sign-in"),
  });
  expect(log).not.toHaveBeenCalled();
});

it("lets an error that is not the API's through", async () => {
  getCurrentMe.mockRejectedValueOnce(new TypeError("a fault of ours"));
  await expect(SidebarUser({ texts })).rejects.toThrow("a fault of ours");
  expect(log).not.toHaveBeenCalled();
});
