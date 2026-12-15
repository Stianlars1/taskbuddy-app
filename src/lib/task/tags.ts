import { maxTags, tagNameSchema } from "./edit";

// The tag field's rules. The API finds a tag by its exact name and counts two
// names that differ only in case as one, so the field does the same: a name
// the task has is not added again, and a name the user has a tag for takes
// that tag's spelling rather than making a second tag.

const same = (a: string, b: string) =>
  a.toLocaleLowerCase() === b.toLocaleLowerCase();

export type AddTagResult =
  | { status: "added"; tags: string[] }
  | { status: "there" | "invalid" | "full" };

/** The task's tags with `typed` added last, or why it is not. */
export function addTag(
  tags: readonly string[],
  typed: string,
  known: readonly string[],
): AddTagResult {
  const parsed = tagNameSchema.safeParse(typed);
  if (!parsed.success) return { status: "invalid" };
  // The API tells "Design" from "design": the very same name first.
  const name =
    known.find((one) => one === parsed.data) ??
    known.find((one) => same(one, parsed.data)) ??
    parsed.data;
  if (tags.some((one) => same(one, name))) return { status: "there" };
  if (tags.length >= maxTags) return { status: "full" };
  return { status: "added", tags: [...tags, name] };
}

/** The user's tags to offer: not on the task, holding what is typed. */
export function tagSuggestions(
  known: readonly string[],
  tags: readonly string[],
  typed: string,
): string[] {
  const query = typed.trim().toLocaleLowerCase();
  return known.filter(
    (name) =>
      !tags.some((one) => same(one, name)) &&
      name.toLocaleLowerCase().includes(query),
  );
}
