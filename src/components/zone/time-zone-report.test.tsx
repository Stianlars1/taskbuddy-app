import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ZoneRouteAnswer } from "@/lib/zone/answer";

// The report keeps its state per document (module), so each test loads the
// component afresh.

const refresh = vi.fn();
const reportZone =
  vi.fn<(locale: string, zone: string) => Promise<ZoneRouteAnswer>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next-intl", () => ({ useLocale: () => "en" }));
vi.mock("./report", () => ({
  reportZone: (locale: string, zone: string) => reportZone(locale, zone),
}));

let zone = "Pacific/Kiritimati";

beforeEach(() => {
  vi.resetModules();
  refresh.mockReset();
  reportZone.mockReset();
  zone = "Pacific/Kiritimati";
  const own = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...own.call(this), timeZone: zone };
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__tbZoneStale;
});

async function mount() {
  const { TimeZoneReport } = await import("./time-zone-report");
  render(<TimeZoneReport />);
}

const saved = (changed = false): ZoneRouteAnswer => ({
  status: "saved",
  changed,
});

describe("TimeZoneReport", () => {
  it("reports once, and does not refresh a page rendered for the zone", async () => {
    reportZone.mockResolvedValue(saved());
    await act(mount);
    expect(reportZone.mock.calls).toEqual([["en", "Pacific/Kiritimati"]]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes a page the script before paint could not load again", async () => {
    (window as unknown as Record<string, unknown>).__tbZoneStale = 1;
    reportZone.mockResolvedValue(saved());
    await act(mount);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("reports the new zone when it changed while a report was on its way", async () => {
    let answer!: (value: ZoneRouteAnswer) => void;
    reportZone.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    reportZone.mockResolvedValue(saved());
    await act(mount);
    // The computer moved; the tab comes back while the first report waits.
    zone = "Pacific/Pago_Pago";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reportZone).toHaveBeenCalledTimes(1);
    await act(async () => answer(saved()));
    expect(reportZone.mock.calls).toEqual([
      ["en", "Pacific/Kiritimati"],
      ["en", "Pacific/Pago_Pago"],
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not try again after a failed report of the same zone", async () => {
    reportZone.mockResolvedValue({ status: "failed" });
    await act(mount);
    await act(async () => {});
    expect(reportZone).toHaveBeenCalledTimes(1);
  });
});
