import { act, fireEvent, render, screen } from "@testing-library/react";
import { RadioGroup } from "radix-ui";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChoiceGroup } from "./choice";

function Group({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState("light");
  return (
    <ChoiceGroup
      aria-label="Theme"
      value={value}
      onValueChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    >
      {["light", "dark", "system"].map((item) => (
        <RadioGroup.Item key={item} value={item} aria-label={item} />
      ))}
    </ChoiceGroup>
  );
}

/** Radix moves the focus in a timeout after the keydown. */
function runTimers() {
  act(() => {
    vi.runAllTimers();
  });
}

describe("ChoiceGroup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("chooses the radio a quick arrow press moves to (keyup before the move)", () => {
    const onChange = vi.fn();
    render(<Group onChange={onChange} />);
    const light = screen.getByRole("radio", { name: "light" });
    act(() => light.focus());

    fireEvent.keyDown(light, { key: "ArrowRight" });
    fireEvent.keyUp(light, { key: "ArrowRight" });
    runTimers();

    const dark = screen.getByRole("radio", { name: "dark" });
    expect(document.activeElement).toBe(dark);
    expect(dark.getAttribute("aria-checked")).toBe("true");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("dark");
  });

  it("chooses once when the key is still down as the focus moves", () => {
    const onChange = vi.fn();
    render(<Group onChange={onChange} />);
    const light = screen.getByRole("radio", { name: "light" });
    act(() => light.focus());

    fireEvent.keyDown(light, { key: "ArrowLeft" });
    runTimers();
    fireEvent.keyUp(document.activeElement ?? light, { key: "ArrowLeft" });

    const system = screen.getByRole("radio", { name: "system" });
    expect(document.activeElement).toBe(system);
    expect(system.getAttribute("aria-checked")).toBe("true");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("system");
  });

  it("chooses nothing on a key that is not an arrow", () => {
    const onChange = vi.fn();
    render(<Group onChange={onChange} />);
    const light = screen.getByRole("radio", { name: "light" });
    act(() => light.focus());

    fireEvent.keyDown(light, { key: "End" });
    fireEvent.keyUp(light, { key: "End" });
    runTimers();

    expect(onChange).not.toHaveBeenCalled();
  });
});
