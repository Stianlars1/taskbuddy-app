// The name fields of Settings › Profil, checked in the browser before they are
// sent and again in the server action, by the API's rule for `MePatch`
// (`V2Text.line`): one line, 1 to 100 characters after trimming. The errors
// are keys: the page has the texts, in the user's language.

export const maxNameLength = 100;

export type NameField = "firstName" | "lastName";
export const nameFields: NameField[] = ["firstName", "lastName"];

export type NameErrorCode = "required" | "tooLong" | "oneLine";
export type NameFieldErrors = Partial<Record<NameField, NameErrorCode>>;

export type Names = Record<NameField, string>;

/**
 * A control character (tabs and line breaks included), a line or paragraph
 * separator, or half of a surrogate pair without the other: the API refuses
 * them all, before it trims.
 */
const notOneLine = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const loneSurrogate =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** The first rule the name breaks, or undefined. */
export function checkName(value: string): NameErrorCode | undefined {
  if (notOneLine.test(value) || loneSurrogate.test(value)) return "oneLine";
  const trimmed = value.trim();
  if (trimmed === "") return "required";
  // Counted as the API counts: code points, so an emoji is one.
  if (Array.from(trimmed).length > maxNameLength) return "tooLong";
  return undefined;
}

/**
 * What to send: only the names that differ from the saved ones once trimmed,
 * trimmed. A name left as it is saved is not sent, even when the old app
 * saved it with spaces around it. Empty when nothing changed.
 */
export function changedNames(saved: Names, values: Names): Partial<Names> {
  const patch: Partial<Names> = {};
  for (const field of nameFields) {
    if (values[field] === saved[field]) continue;
    const value = values[field].trim();
    if (value !== saved[field]) patch[field] = value;
  }
  return patch;
}

/**
 * What to send, and the rules it breaks. Only what is sent is checked: the old
 * app took any name, and one the user leaves as it is must not keep them
 * from changing the other. A name the user cleared is a change, and checked.
 */
export function namesToSave(
  saved: Names,
  values: Names,
): { patch: Partial<Names>; errors: NameFieldErrors } {
  const patch = changedNames(saved, values);
  const errors: NameFieldErrors = {};
  for (const field of nameFields) {
    if (!(field in patch)) continue;
    const error = checkName(values[field]);
    if (error) errors[field] = error;
  }
  return { patch, errors };
}
