// Input types where a key types nothing: a shortcut there does no harm.
const notTyped = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * True when the key goes to something that takes text: a text field, a select,
 * or an editor (contenteditable). The app's shortcuts leave those alone, so that
 * Cmd/Ctrl+B there is bold, or nothing, and never the sidebar.
 */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return !notTyped.has(target.type);
  return (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    // jsdom has no isContentEditable; browsers inherit it from an ancestor.
    target.closest("[contenteditable]:not([contenteditable='false'])") !== null
  );
}
