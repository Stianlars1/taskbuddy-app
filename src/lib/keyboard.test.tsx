import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";

import { isTextEntry } from "./keyboard";

describe("isTextEntry", () => {
  const element = (html: string) => {
    document.body.innerHTML = html;
    return document.body.querySelector("[data-target]");
  };

  it("is true where keys type text", () => {
    for (const html of [
      `<input data-target>`,
      `<input type="search" data-target>`,
      `<textarea data-target></textarea>`,
      `<select data-target></select>`,
      `<div contenteditable="true"><p data-target>Text</p></div>`,
      `<div contenteditable data-target></div>`,
    ]) {
      expect(isTextEntry(element(html)), html).toBe(true);
    }
  });

  it("is false elsewhere", () => {
    for (const html of [
      `<button type="button" data-target>B</button>`,
      `<input type="checkbox" data-target>`,
      `<div data-target></div>`,
      `<div contenteditable="false"><p data-target>Text</p></div>`,
    ]) {
      expect(isTextEntry(element(html)), html).toBe(false);
    }
    expect(isTextEntry(null)).toBe(false);
    expect(isTextEntry(window)).toBe(false);
  });
});

function State() {
  const { open } = useSidebar();
  return (
    <>
      <p>{open ? "open" : "closed"}</p>
      <input aria-label="Title" />
      <div contentEditable suppressContentEditableWarning aria-label="Notes">
        Text
      </div>
    </>
  );
}

describe("Cmd/Ctrl+B", () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

  it("toggles the sidebar from the page", () => {
    render(
      <SidebarProvider>
        <State />
      </SidebarProvider>,
    );
    fireEvent.keyDown(document.body, { key: "b", metaKey: true });
    expect(screen.getByText("closed")).toBeDefined();
    fireEvent.keyDown(document.body, { key: "b", ctrlKey: true });
    expect(screen.getByText("open")).toBeDefined();
  });

  it("is left to a text field and an editor", () => {
    render(
      <SidebarProvider>
        <State />
      </SidebarProvider>,
    );
    // Checked after each key: two toggles would cancel out.
    fireEvent.keyDown(screen.getByLabelText("Title"), {
      key: "b",
      metaKey: true,
    });
    expect(screen.getByText("open")).toBeDefined();
    fireEvent.keyDown(screen.getByLabelText("Notes"), {
      key: "b",
      ctrlKey: true,
    });
    expect(screen.getByText("open")).toBeDefined();
  });
});
