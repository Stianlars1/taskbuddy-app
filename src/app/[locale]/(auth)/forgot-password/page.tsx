import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AuthPanel } from "@/components/auth/auth-panel";
import { ForgotForm } from "@/components/auth/forgot-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth.forgotPassword");
  return { title: t("title") };
}

// The auth layout and its parts as they are: no frame of its own yet.
export default async function ForgotPasswordPage() {
  const [t, shared] = await Promise.all([
    getTranslations("Auth.forgotPassword"),
    getTranslations("Auth"),
  ]);

  return (
    <AuthPanel
      heading={t("title")}
      lead={t("lead")}
      other={{
        prompt: t("otherPrompt"),
        label: t("otherLink"),
        href: "/sign-in",
      }}
    >
      <ForgotForm
        texts={{
          email: shared("fields.email"),
          emailPlaceholder: shared("fields.emailPlaceholder"),
          submit: t("submit"),
          submitting: t("submitting"),
          emailInvalid: shared("errors.emailInvalid"),
          sent: { title: t("sent.title"), description: t("sent.description") },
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
