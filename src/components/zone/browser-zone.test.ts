import { describe, expect, it, vi } from "vitest";

import { beforePaint, reloadKey, staleKey } from "./browser-zone";

// The script that runs before paint, run against a page of its own: a cookie
// jar that keeps `name=value` (and can refuse), storage that can throw, and a
// location that records a reload.

type Page = {
  protocol?: "http:" | "https:";
  cookies?: Record<string, string>;
  refuseCookies?: boolean;
  noStorage?: boolean;
  stored?: Record<string, string>;
};

function run(script: string, page: Page = {}) {
  const jar: Record<string, string> = { ...page.cookies };
  const written: string[] = [];
  const document = {
    get cookie() {
      return Object.entries(jar)
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
    },
    set cookie(text: string) {
      written.push(text);
      if (page.refuseCookies) return;
      const [pair = ""] = text.split("; ");
      const at = pair.indexOf("=");
      jar[pair.slice(0, at)] = pair.slice(at + 1);
    },
    documentElement: { style: { visibility: "" } },
  };
  const stored: Record<string, string> = { ...page.stored };
  const sessionStorage = {
    getItem(key: string) {
      if (page.noStorage) throw new Error("blocked");
      return stored[key] ?? null;
    },
    setItem(key: string, value: string) {
      if (page.noStorage) throw new Error("blocked");
      stored[key] = value;
    },
  };
  const location = { protocol: page.protocol ?? "http:", reload: vi.fn() };
  const window: Record<string, unknown> = {};
  new Function("document", "location", "sessionStorage", "window", script)(
    document,
    location,
    sessionStorage,
    window,
  );
  return { jar, written, stored, location, window, document };
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const encoded = encodeURIComponent(zone);

describe("the script before paint", () => {
  it("writes the plain cookie on http and the __Host- one on https", () => {
    const http = run(beforePaint(false));
    expect(http.jar).toEqual({ tb_zone_browser: encoded });
    expect(http.written[0]).not.toContain("Secure");

    const https = run(beforePaint(false), { protocol: "https:" });
    expect(https.jar).toEqual({ "__Host-tb_zone_browser": encoded });
    expect(https.written[0]).toMatch(/; Path=\/;.*; Secure$/);
    expect(https.written[0]).not.toContain("Domain");
  });

  it("on https, does not take a plain cookie for its own", () => {
    const page = run(beforePaint(true), {
      protocol: "https:",
      cookies: { tb_zone_browser: encoded },
    });
    expect(page.jar["__Host-tb_zone_browser"]).toBe(encoded);
    expect(page.location.reload).toHaveBeenCalledOnce();
  });

  it("leaves a page alone that was rendered with the browser's zone", () => {
    const page = run(beforePaint(true), {
      cookies: { tb_zone_browser: encoded },
    });
    expect(page.written).toEqual([]);
    expect(page.window[staleKey]).toBeUndefined();
    expect(page.location.reload).not.toHaveBeenCalled();
  });

  it("loads a signed-in page again once, and notes it was rendered without the zone", () => {
    const page = run(beforePaint(true));
    expect(page.window[staleKey]).toBe(1);
    expect(page.stored[reloadKey]).toBe(zone);
    expect(page.document.documentElement.style.visibility).toBe("hidden");
    expect(page.location.reload).toHaveBeenCalledOnce();

    // The cookie was lost on the way: not a second time for this zone.
    const again = run(beforePaint(true), { stored: page.stored });
    expect(again.window[staleKey]).toBe(1);
    expect(again.location.reload).not.toHaveBeenCalled();
  });

  it("does not load again without storage or a kept cookie, but notes the page is stale", () => {
    for (const page of [
      run(beforePaint(true), { noStorage: true }),
      run(beforePaint(true), { refuseCookies: true }),
    ]) {
      expect(page.window[staleKey]).toBe(1);
      expect(page.location.reload).not.toHaveBeenCalled();
      expect(page.document.documentElement.style.visibility).toBe("");
    }
  });

  it("on an auth page only writes the cookie", () => {
    const page = run(beforePaint(false));
    expect(page.jar).toEqual({ tb_zone_browser: encoded });
    expect(page.window[staleKey]).toBeUndefined();
    expect(page.location.reload).not.toHaveBeenCalled();
  });
});
