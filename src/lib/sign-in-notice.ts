// What the sign-in page can tell someone who just left the app: the query
// parameter and its values. Anyone can write the address, so each notice says
// only what is true of that visit and harms no other.

export const noticeParam = "notice";
/** The account was just deleted. */
export const deletedNotice = "deleted";
/** A reset link has just set a new password; every session was ended. */
export const passwordResetNotice = "password-reset";

export const signInNotices = [deletedNotice, passwordResetNotice] as const;
export type SignInNotice = (typeof signInNotices)[number];
