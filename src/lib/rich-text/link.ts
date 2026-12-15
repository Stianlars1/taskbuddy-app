// The one rule for a link's address, used where a text is shown (display.ts,
// on the server) and where it is edited (the editor, in the browser).

/** The addresses a link may have: a web address with its host, or mail.
 * "https:/x" or "https:?x" would be read against this app's own address. (A
 * browser reads "\\" as "/" in a web address.) */
const webAddress = /^(?:https?:[\\/]{2}|mailto:)/i;

/**
 * `href` as the link keeps it, or null for none. Read as a browser reads it
 * (white space and control characters at the ends, U+0000 to U+0020, and tabs
 * and line breaks anywhere are ignored), it must be a web address with its
 * host or a mail address. What is kept is the address written out in full, as
 * the URL parser reads it: nothing in it is read against this app's address.
 */
export function linkAddress(href: string | undefined): { href: string } | null {
  if (!href) return null;
  const read = href.replace(
    /^[\u0000-\u0020]+|[\u0000-\u0020]+$|[\t\n\r]/g,
    "",
  );
  if (!webAddress.test(read)) return null;
  try {
    const url = new URL(read);
    return ["http:", "https:", "mailto:"].includes(url.protocol)
      ? { href: url.href }
      : null;
  } catch {
    return null;
  }
}
