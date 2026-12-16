"use client";

import { CircleCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  noticeParam,
  type SignInNotice as Notice,
  signInNotices,
} from "@/lib/sign-in-notice";

type Texts = { title: string; description: string };

const isNotice = (value: string | null): value is Notice =>
  signInNotices.some((notice) => notice === value);

function NoticeShown({ texts }: { texts: Record<Notice, Texts> }) {
  const notice = useSearchParams().get(noticeParam);
  if (!isNotice(notice)) return null;
  const { title, description } = texts[notice];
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
      <AlertTitle className="font-semibold">{title}</AlertTitle>
      <AlertDescription className="text-pretty text-muted-foreground">
        {description}
      </AlertDescription>
    </Alert>
  );
}

/**
 * On sign-in, right after the account was deleted (`?notice=deleted`, which
 * the sign-out route adds) or a reset link set a new password
 * (`?notice=password-reset`): says what happened. The address is read in the
 * browser, so the page itself stays the same for everyone.
 */
export function SignInNotice({ texts }: { texts: Record<Notice, Texts> }) {
  return (
    <Suspense>
      <NoticeShown texts={texts} />
    </Suspense>
  );
}
