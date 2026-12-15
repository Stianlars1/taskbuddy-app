import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ZoneRouteAnswer } from "@/lib/zone/answer";

// The report and the page's zone keep their state per document (module), so
// each test loads them afresh.

const refresh = vi.fn();
const reportZone =
  vi.fn<(locale: string, zone: string) => Promise<ZoneRouteAnswer>>();

// A new object on each render, which Next's is not: a page renders again at
// most once for an answer, whatever the router.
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
});

/** The shell's report, and a page that shows a day counted in `shown`. */
async function mount(shown: string | null) {
  const { TimeZoneReport } = await import("./time-zone-report");
  const { ZoneShown } = await import("./shown-zone");
  return render(
    <>
      <TimeZoneReport />
      {shown !== null && <ZoneShown zone={shown} />}
    </>,
  );
}

const saved = (zone: string): ZoneRouteAnswer => ({
  status: "saved",
  zone,
  mode: "AUTO",
});

describe("TimeZoneReport", () => {
  it("reports once, and leaves a page counted in the zone in use", async () => {
    reportZone.mockResolvedValue(saved("Pacific/Kiritimati"));
    await act(() => mount("Pacific/Kiritimati"));
    expect(reportZone.mock.calls).toEqual([["en", "Pacific/Kiritimati"]]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders a page counted in another zone again", async () => {
    // Rendered without the browser's zone, or before a report saved another.
    reportZone.mockResolvedValue(saved("Pacific/Kiritimati"));
    await act(() => mount("Pacific/Pago_Pago"));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("leaves a page that shows no day", async () => {
    reportZone.mockResolvedValue(saved("Pacific/Pago_Pago"));
    await act(() => mount(null));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders a page shown after the answer again when its zone is another", async () => {
    reportZone.mockResolvedValue(saved("Pacific/Kiritimati"));
    const { TimeZoneReport } = await import("./time-zone-report");
    const { ZoneShown } = await import("./shown-zone");
    const view = await act(() => render(<TimeZoneReport />));
    // A move inside the app to a board rendered before the answer's cookie.
    await act(async () =>
      view.rerender(
        <>
          <TimeZoneReport />
          <ZoneShown zone="Pacific/Pago_Pago" />
        </>,
      ),
    );
    expect(refresh).toHaveBeenCalledOnce();
    // Rendered again in the same zone (the cookie was not kept): left.
    await act(async () =>
      view.rerender(
        <>
          <TimeZoneReport />
          <ZoneShown zone="Pacific/Pago_Pago" />
        </>,
      ),
    );
    expect(refresh).toHaveBeenCalledOnce();
    expect(reportZone).toHaveBeenCalledOnce();
  });

  it("reports the new zone when it changed while a report was on its way", async () => {
    let answer!: (value: ZoneRouteAnswer) => void;
    reportZone.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    reportZone.mockResolvedValue(saved("Pacific/Pago_Pago"));
    await act(() => mount("Pacific/Kiritimati"));
    // The computer moved; the tab comes back while the first report waits.
    zone = "Pacific/Pago_Pago";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reportZone).toHaveBeenCalledTimes(1);
    await act(async () => answer(saved("Pacific/Kiritimati")));
    expect(reportZone.mock.calls).toEqual([
      ["en", "Pacific/Kiritimati"],
      ["en", "Pacific/Pago_Pago"],
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not try again after a failed report of the same zone", async () => {
    reportZone.mockResolvedValue({ status: "failed" });
    await act(() => mount("Pacific/Pago_Pago"));
    await act(async () => {});
    // The tab comes back, in the same zone: no report until the next document.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    }
    expect(reportZone).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reports again after a sign-in in the same document", async () => {
    // The session ran out: signed out. The sign-in page and the way back to
    // the app are moves inside the app, so the module keeps its state.
    reportZone.mockResolvedValueOnce({ status: "signedOut" });
    reportZone.mockResolvedValue(saved("Pacific/Kiritimati"));
    const view = await act(() => mount(null));
    view.unmount();
    await act(() => mount(null));
    expect(reportZone.mock.calls).toEqual([
      ["en", "Pacific/Kiritimati"],
      ["en", "Pacific/Kiritimati"],
    ]);
  });

  it("reports again after a failed report when the zone changed", async () => {
    reportZone.mockResolvedValueOnce({ status: "signedOut" });
    reportZone.mockResolvedValue(saved("Pacific/Pago_Pago"));
    await act(() => mount(null));
    zone = "Pacific/Pago_Pago";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reportZone.mock.calls).toEqual([
      ["en", "Pacific/Kiritimati"],
      ["en", "Pacific/Pago_Pago"],
    ]);
  });
});
