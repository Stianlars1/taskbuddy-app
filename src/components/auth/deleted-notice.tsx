"use client";

import { CircleCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { deletedNotice, noticeParam } from "@/lib/sign-in-notice";

type Texts = { title: string; description: string };

function Notice({ texts }: { texts: Texts }) {
  const shown = useSearchParams().get(noticeParam) === deletedNotice;
  if (!shown) return null;
  return (
    // A calm status, not an error: it is what the user asked for.
    <Alert
      role="status"
      className="gap-x-3 border-border-strong bg-surface px-3.5 py-3 leading-[1.45] has-[>svg]:gap-x-3"
    >
      <CircleCheck
        aria-hidden="true"
        strokeWidth={1.75}
        className="text-success"
      />
      <AlertTitle className="font-semibold">{texts.title}</AlertTitle>
      <AlertDescription className="text-pretty text-muted-foreground">
        {texts.description}
      </AlertDescription>
    </Alert>
  );
}

/**
 * On sign-in, right after the account was deleted (`?notice=deleted`, which
 * the sign-out route adds): says that it is gone. The address is read in the
 * browser, so the page itself stays the same for everyone.
 */
export function DeletedNotice({ texts }: { texts: Texts }) {
  return (
    <Suspense>
      <Notice texts={texts} />
    </Suspense>
  );
}
