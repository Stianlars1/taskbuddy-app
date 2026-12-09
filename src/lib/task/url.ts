// Which task the board shows in its panel is in the address: `?task=123`. So a
// task can be linked to, the browser's Back closes the panel, and a reload
// opens it again.

export const taskParam = "task";

/**
 * The task the address asks for, as it is written there, or null when it asks
 * for none. A value that cannot be a task's id is kept: the panel says that no
 * such task was found. Of a parameter given twice the first counts, as
 * `URLSearchParams.get` reads it in the browser.
 */
export function taskInAddress(
  value: string | string[] | null | undefined,
): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first ? first : null;
}

/** The task's id in `value`, or null when it cannot be one. */
export function taskIdOf(value: string): number | null {
  if (!/^[1-9]\d{0,15}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * The address with the panel showing task `id`, or with no panel for null.
 * Every other parameter stays as it is.
 */
export function addressWithTask(
  pathname: string,
  search: string | URLSearchParams,
  id: number | null,
): string {
  const params = new URLSearchParams(search);
  if (id === null) params.delete(taskParam);
  else params.set(taskParam, String(id));
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
