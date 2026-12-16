import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AuthPanel } from "@/components/auth/auth-panel";
import { ResetForm } from "@/components/auth/reset-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth.resetPassword");
  return { title: t("title") };
}

/**
 * The page of a reset link, with its token. The proxy has moved the token into
 * a cookie (src/server/auth/reset-token.ts), and shows `no-link` in this
 * page's place when there is none. Whether the API still takes it is only
 * known when the form is sent: a link it refuses comes back here without its
 * token. The auth layout and its parts as they are: no frame of its own yet.
 */
export default async function ResetPasswordPage() {
  const [t, shared] = await Promise.all([
    getTranslations("Auth.resetPassword"),
    getTranslations("Auth"),
  ]);

  return (
    <AuthPanel
      heading={t("title")}
      lead={t("lead")}
      other={{ label: t("otherLink"), href: "/sign-in" }}
    >
      <ResetForm
        texts={{
          password: t("password"),
          passwordPlaceholder: t("passwordPlaceholder"),
          passwordHint: t("passwordHint"),
          repeatPassword: t("repeatPassword"),
          submit: t("submit"),
          submitting: t("submitting"),
          errors: {
            passwordTooShort: shared("errors.passwordTooShort"),
            passwordTooSimple: shared("errors.passwordTooSimple"),
            passwordTooLong: shared("errors.passwordTooLong"),
            repeatMismatch: shared("errors.repeatMismatch"),
            passwordUnchanged: shared("errors.passwordUnchanged"),
          },
          alerts: {
            // Never shown: the action only fails as `unavailable`.
            refused: {
              title: shared("alerts.unavailable.title"),
              description: shared("alerts.unavailable.description"),
            },
            messageTitle: shared("alerts.unavailable.title"),
            unavailable: {
              title: t("failed.title"),
              description: t("failed.description"),
            },
            outdated: {
              title: shared("alerts.outdated.title"),
              description: shared("alerts.outdated.description"),
            },
          },
        }}
      />
    </AuthPanel>
  );
}
