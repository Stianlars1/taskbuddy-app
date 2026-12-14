import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { debounceMs } from "@/lib/search/controller";
import type { Hit, SearchAnswer } from "@/lib/search/schema";

import messages from "../../../messages/en.json";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  setTheme: vi.fn(),
  ask: vi.fn<(locale: string, query: string) => Promise<SearchAnswer>>(),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  usePathname: () => "/",
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: mocks.setTheme }),
}));
vi.mock("./ask", () => ({ askSearch: mocks.ask }));

import { SearchPalette } from "./search-palette";

// What cmdk and the palette use and jsdom does not have.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
Element.prototype.scrollIntoView = () => {};
Element.prototype.checkVisibility = () => true;

beforeEach(() => {
  vi.resetAllMocks();
});

const hitOf = (id: number, title: string, boards = [1]): Hit => ({
  id,
  title,
  status: "CREATED",
  boards: boards.map((board) => ({ id: board, name: `Board ${board}` })),
  priority: null,
  due: null,
  tags: [],
});
const found = (...hits: Hit[]): SearchAnswer => ({ status: "found", hits });

async function openPalette(): Promise<HTMLElement> {
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <SearchPalette />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Search tasks" }));
  return screen.findByRole("combobox");
}

const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

/** Enter as a browser does it: the click comes unless the key was taken. */
function enterOn(element: HTMLElement) {
  element.focus();
  if (fireEvent.keyDown(element, { key: "Enter" })) fireEvent.click(element);
}

/** The row a screen reader is told about, through the field. */
function activeRow(field: HTMLElement): string | null {
  const id = field.getAttribute("aria-activedescendant");
  return id === null ? null : (document.getElementById(id)?.textContent ?? "");
}

describe("SearchPalette", () => {
  it("opens the row chosen with the arrows, and tells which one it is", async () => {
    mocks.ask.mockResolvedValue(found(hitOf(1, "First"), hitOf(2, "Second")));
    const field = await openPalette();
    expect(activeRow(field)).toContain("Switch to dark theme");
    type(field, "x");
    await screen.findByRole("option", { name: /First/ });
    expect(activeRow(field)).toContain("First");

    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(activeRow(field)).toContain("Second");

    // The next answer starts at its first row again.
    mocks.ask.mockResolvedValue(found(hitOf(3, "Third"), hitOf(2, "Second")));
    type(field, "xy");
    await screen.findByRole("option", { name: /Third/ });
    expect(activeRow(field)).toContain("Third");

    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/boards/1?task=2", {
      scroll: true,
    });
  });

  it("opens nothing with Enter while it asks for the next query", async () => {
    mocks.ask.mockResolvedValue(found(hitOf(1, "Front page")));
    const field = await openPalette();
    type(field, "front");
    await screen.findByRole("option", { name: /Front/ });
    // "to" is in the theme action's name: that row must not be taken either.
    type(field, "to");
    expect(activeRow(field)).toBeNull();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.setTheme).not.toHaveBeenCalled();
    // A row the user moves to can be taken: here the one after the first.
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(activeRow(field)).toContain("Switch to dark theme");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(mocks.setTheme).toHaveBeenCalledOnce();
  });

  it("forgets a move when more is typed, and does not count an IME's keys", async () => {
    mocks.ask.mockResolvedValue(found(hitOf(1, "First"), hitOf(2, "Second")));
    const field = await openPalette();
    type(field, "x");
    await screen.findByRole("option", { name: /First/ });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    type(field, "xy");
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "ArrowDown", isComposing: true });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("waits, when it is opened again, for the search it was closed on", async () => {
    let answer: (value: SearchAnswer) => void = () => {};
    mocks.ask.mockReturnValueOnce(new Promise((done) => (answer = done)));
    mocks.ask.mockResolvedValue(found(hitOf(2, "Second")));
    const field = await openPalette();
    type(field, "slow");
    await vi.waitFor(() => expect(mocks.ask).toHaveBeenCalledOnce());
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Search tasks" }));
    type(await screen.findByRole("combobox"), "fast");
    await act(() => new Promise((done) => setTimeout(done, debounceMs + 100)));
    expect(mocks.ask).toHaveBeenCalledOnce();
    answer(found(hitOf(1, "First")));
    await screen.findByRole("option", { name: /Second/ });
    expect(screen.queryByRole("option", { name: /First/ })).toBeNull();
  });

  it("offers to try again after a search that took too long", async () => {
    mocks.ask.mockResolvedValue({ status: "unavailable" });
    type(await openPalette(), "x");
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeTruthy();
  });

  it("lists a task on no board, and does not open it", async () => {
    mocks.ask.mockResolvedValue(
      found(hitOf(1, "Homeless", []), hitOf(2, "Housed")),
    );
    const field = await openPalette();
    type(field, "ho");
    const row = await screen.findByRole("option", { name: /Homeless/ });
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.textContent).toContain("Not on any board");
    expect(activeRow(field)).toContain("Housed");
    fireEvent.click(row);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("switches the theme from its action, and closes", async () => {
    const field = await openPalette();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(mocks.setTheme).toHaveBeenCalledExactlyOnceWith("dark");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("leaves Enter on its own buttons to them", async () => {
    mocks.ask.mockResolvedValue({ status: "failed" });
    const field = await openPalette();
    type(field, "to");
    const again = await screen.findByRole("button", { name: "Try again" });
    mocks.ask.mockResolvedValue(found(hitOf(1, "Tomatoes")));
    enterOn(again);
    // The button is gone with the message: the field has the focus.
    expect(document.activeElement).toBe(field);
    await screen.findByRole("option", { name: /Tomatoes/ });
    expect(mocks.ask).toHaveBeenCalledTimes(2);

    enterOn(screen.getByRole("button", { name: "Close search" }));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.setTheme).not.toHaveBeenCalled();
  });

  it("says that the session is gone, with a way back in", async () => {
    mocks.ask.mockResolvedValue({ status: "signedOut" });
    type(await openPalette(), "x");
    await screen.findByRole("button", { name: "Sign in again" });
    expect(screen.getByRole("status").textContent).toBe(
      messages.SearchPalette.signedOut,
    );
  });

  it("takes no more than the API does, and offers no action for a text it cannot ask for", async () => {
    const field = await openPalette();
    expect(field.getAttribute("maxlength")).toBe("100");
    type(field, "a\tb");
    expect(screen.queryAllByRole("option")).toEqual([]);
  });

  it("opens once for a key held down", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SearchPalette />
      </NextIntlClientProvider>,
    );
    const key = { key: "k", ctrlKey: true };
    act(() => void fireEvent.keyDown(document.body, key));
    act(() => void fireEvent.keyDown(document.body, { ...key, repeat: true }));
    expect(await screen.findByRole("combobox")).toBeTruthy();
  });
});
