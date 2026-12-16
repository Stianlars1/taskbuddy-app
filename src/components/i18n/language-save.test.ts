import { beforeEach, describe, expect, it, vi } from "vitest";

const saveLanguageAction = vi.fn();
vi.mock("@/server/settings/profile-actions", () => ({
  saveLanguageAction: (language: string) => saveLanguageAction(language),
}));

// The state lives in the module: a fresh one for each test.
async function load() {
  vi.resetModules();
  return import("./language-save");
}

/** Lets the save's answer come back. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("saveLanguageAgain", () => {
  beforeEach(() => {
    saveLanguageAction.mockReset();
  });

  it("does nothing when no save has failed", async () => {
    const { saveLanguage, saveLanguageAgain } = await load();
    saveLanguageAgain("nb");
    expect(saveLanguageAction).not.toHaveBeenCalled();

    saveLanguageAction.mockResolvedValue({ status: "saved" });
    saveLanguage("nb");
    await settle();
    saveLanguageAgain("nb");
    expect(saveLanguageAction).toHaveBeenCalledTimes(1);
  });

  it("saves again after a failed save", async () => {
    const { saveLanguage, saveLanguageAgain } = await load();
    saveLanguageAction.mockResolvedValueOnce({ status: "failed" });
    saveLanguage("nb");
    await settle();

    saveLanguageAction.mockResolvedValueOnce({ status: "saved" });
    saveLanguageAgain("nb");
    await settle();
    expect(saveLanguageAction.mock.calls).toEqual([["nb"], ["nb"]]);

    // Saved now: chosen once more, nothing is sent.
    saveLanguageAgain("nb");
    expect(saveLanguageAction).toHaveBeenCalledTimes(2);
  });

  it("sends one retry when the language is chosen twice while it runs", async () => {
    const { saveLanguage, saveLanguageAgain } = await load();
    saveLanguageAction.mockResolvedValueOnce({ status: "failed" });
    saveLanguage("nb");
    await settle();

    let answer!: (value: { status: "saved" }) => void;
    saveLanguageAction.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    saveLanguageAgain("nb");
    // A double click: the retry has not answered yet.
    saveLanguageAgain("nb");
    answer({ status: "saved" });
    await settle();
    expect(saveLanguageAction).toHaveBeenCalledTimes(2);
  });
});
