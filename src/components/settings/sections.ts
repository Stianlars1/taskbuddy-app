// The sections of the Settings page, in order: the nav links to them by id.
// Profil is filled by a later item (APP-4); Tidssone is not in the design's
// frame and follows Språk.

export const settingsSections = [
  "profile",
  "password",
  "appearance",
  "language",
  "timeZone",
  "tags",
  "account",
] as const;

export type SettingsSection = (typeof settingsSections)[number];

/** The section's element id, the link's fragment: `#time-zone`. */
export function sectionId(section: SettingsSection): string {
  return section === "timeZone" ? "time-zone" : section;
}
