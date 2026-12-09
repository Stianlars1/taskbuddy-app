import { describe, expect, it } from "vitest";

import { addressWithTask, taskIdOf, taskInAddress } from "./url";

describe("taskInAddress", () => {
  it("reads the task the address asks for", () => {
    expect(taskInAddress("12")).toBe("12");
    expect(taskInAddress("abc")).toBe("abc");
  });

  it("is null when the address asks for none", () => {
    expect(taskInAddress(undefined)).toBeNull();
    expect(taskInAddress(null)).toBeNull();
    expect(taskInAddress("")).toBeNull();
    expect(taskInAddress([])).toBeNull();
  });

  it("takes the first of a parameter given twice, as the browser does", () => {
    expect(taskInAddress(["7", "8"])).toBe("7");
    expect(new URLSearchParams("task=7&task=8").get("task")).toBe("7");
  });
});

describe("taskIdOf", () => {
  it("reads a positive whole number", () => {
    expect(taskIdOf("1")).toBe(1);
    expect(taskIdOf("9007199254740991")).toBe(9007199254740991);
  });

  it.each([
    "0",
    "-1",
    "01",
    "1.5",
    "1e3",
    " 1",
    "1 ",
    "+1",
    "0x10",
    "abc",
    "9007199254740992",
    "12345678901234567",
  ])("refuses %j", (value) => {
    expect(taskIdOf(value)).toBeNull();
  });
});

describe("addressWithTask", () => {
  it("adds the task to the address", () => {
    expect(addressWithTask("/nb/boards/3", "", 12)).toBe(
      "/nb/boards/3?task=12",
    );
  });

  it("replaces the task that is there", () => {
    expect(addressWithTask("/nb/boards/3", "?task=4", 12)).toBe(
      "/nb/boards/3?task=12",
    );
  });

  it("removes the task, and the question mark with it", () => {
    expect(addressWithTask("/nb/boards/3", "?task=12", null)).toBe(
      "/nb/boards/3",
    );
    expect(addressWithTask("/nb/boards/3", "task=12&task=13", null)).toBe(
      "/nb/boards/3",
    );
  });

  it("keeps every other parameter", () => {
    expect(
      addressWithTask(
        "/en/boards/3",
        new URLSearchParams("filter=tag%3ADesign&task=4&sort=manual"),
        null,
      ),
    ).toBe("/en/boards/3?filter=tag%3ADesign&sort=manual");
    expect(addressWithTask("/en/boards/3", "?filter=a", 9)).toBe(
      "/en/boards/3?filter=a&task=9",
    );
  });
});
