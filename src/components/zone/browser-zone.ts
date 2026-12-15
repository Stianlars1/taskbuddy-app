import { browserZoneCookie, secureBrowserZoneCookie } from "@/lib/zone/zone";

// The browser's side of the zone cookie (src/lib/zone/zone.ts). The script
// that runs before paint (zone-script.tsx) has its own copy of these lines, as
// text: keep the two the same.

/** Where the script that runs before paint notes that it reloaded the page. */
export const reloadKey = "tb-zone-reload";

/** The browser's zone, or null when it does not say. */
export function browserZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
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
 * it hides the page and loads it again, once per zone in this tab, and only
 * when the cookie is kept (a browser that refuses it would load forever).
 * Without the second load, the browser's report renders the page again when
 * its day is wrong (shown-zone.tsx).
 */
export function beforePaint(reload: boolean): string {
  const plain = JSON.stringify(browserZoneCookie);
  const secure = JSON.stringify(secureBrowserZoneCookie);
  const key = JSON.stringify(reloadKey);
  const again = reload
    ? `if(read()!==z)return;try{if(sessionStorage.getItem(${key})===z)return;sessionStorage.setItem(${key},z)}catch(e){return}var d=document.documentElement;d.style.visibility="hidden";setTimeout(function(){d.style.visibility=""},4000);location.reload();`
    : "";
  return `(function(){try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(!z)return;var s=location.protocol==="https:";var n=s?${secure}:${plain};function read(){var p=document.cookie.split("; ");for(var i=0;i<p.length;i++){var e=p[i].indexOf("=");if(p[i].slice(0,e)===n){try{return decodeURIComponent(p[i].slice(e+1))}catch(x){return null}}}return null}if(read()===z)return;document.cookie=n+"="+encodeURIComponent(z)+"; Path=/; Max-Age=31536000; SameSite=Lax"+(s?"; Secure":"");${again}}catch(e){}})()`;
}
