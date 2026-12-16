import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AuthPanel } from "@/components/auth/auth-panel";
import { primaryActionClassName } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth.resetPassword.invalid");
  return { title: t("title") };
}

/**
 * What the address of a reset link shows when it has no token: the proxy
 * shows this page in its place (src/server/auth/reset-token.ts). One text for
 * a link that is used, expired, unknown or cut short, and the way to a new
 * one. The auth layout and its parts as they are: no frame of its own yet.
 */
export default async function ResetLinkFailsPage() {
  const t = await getTranslations("Auth.resetPassword");
  return (
    <AuthPanel
      heading={t("invalid.title")}
      lead={t("invalid.lead")}
      other={{ label: t("otherLink"), href: "/sign-in" }}
    >
      <Button asChild className={primaryActionClassName}>
        <Link href="/forgot-password" prefetch={false}>
          {t("invalid.newLink")}
        </Link>
      </Button>
    </AuthPanel>
  );
}
