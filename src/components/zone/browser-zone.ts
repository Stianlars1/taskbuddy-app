import { browserZoneCookie, secureBrowserZoneCookie } from "@/lib/zone/zone";

// The browser's side of the zone cookie (src/lib/zone/zone.ts). The script
// that runs before paint (zone-script.tsx) has its own copy of these lines, as
// text: keep the two the same.

/** Where the script that runs before paint notes that it reloaded the page. */
export const reloadKey = "tb-zone-reload";

/**
 * Set on `window` by the script before paint on a signed-in page whose request
 * did not have the browser's zone, when it did not load the page again (no
 * storage, say): the page may show another day until it is rendered again.
 */
export const staleKey = "__tbZoneStale";

/** The browser's zone, or null when it does not say. */
export function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** True when this document was rendered without the browser's zone. */
export function renderedWithoutZone(): boolean {
  return (window as unknown as Record<string, unknown>)[staleKey] === 1;
}

/** The cookie's attributes: `__Host-` on https (Secure, Path=/, no Domain). */
function cookieName(): string {
  return window.location.protocol === "https:"
    ? secureBrowserZoneCookie
    : browserZoneCookie;
}

export function writeBrowserZone(zone: string): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${cookieName()}=${encodeURIComponent(zone)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

/**
 * The script that runs before the first paint. It writes the browser's zone to
 * its cookie when the cookie holds another or none. With `reload` (a signed-in
 * page), the page was then rendered without the zone and may show another day:
 * it notes so (`staleKey`), hides the page and loads it again, once per zone
 * in this tab, and only when the cookie is kept (a browser that refuses it
 * would load forever). Without the second load, the browser's report
 * (time-zone-report.tsx) renders the page again.
 */
export function beforePaint(reload: boolean): string {
  const plain = JSON.stringify(browserZoneCookie);
  const secure = JSON.stringify(secureBrowserZoneCookie);
  const key = JSON.stringify(reloadKey);
  const stale = JSON.stringify(staleKey);
  const again = reload
    ? `window[${stale}]=1;if(read()!==z)return;try{if(sessionStorage.getItem(${key})===z)return;sessionStorage.setItem(${key},z)}catch(e){return}var d=document.documentElement;d.style.visibility="hidden";setTimeout(function(){d.style.visibility=""},4000);location.reload();`
    : "";
  return `(function(){try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(!z)return;var s=location.protocol==="https:";var n=s?${secure}:${plain};function read(){var p=document.cookie.split("; ");for(var i=0;i<p.length;i++){var e=p[i].indexOf("=");if(p[i].slice(0,e)===n){try{return decodeURIComponent(p[i].slice(e+1))}catch(x){return null}}}return null}if(read()===z)return;document.cookie=n+"="+encodeURIComponent(z)+"; Path=/; Max-Age=31536000; SameSite=Lax"+(s?"; Secure":"");${again}}catch(e){}})()`;
}
