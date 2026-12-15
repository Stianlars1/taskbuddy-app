"use client";

import { LogOut, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import { type SubmitEvent, useRef, useState, useTransition } from "react";

import { useSignOut } from "@/components/session/use-sign-out";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  type DeleteAccountResult,
  deleteAccountAction,
  signOutEverywhereAction,
} from "@/server/settings/account-actions";

import { PasswordInput } from "./password";
import { SettingsCard } from "./section";

const buttonBase =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md border px-3.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface aria-disabled:cursor-wait active:scale-[0.97] motion-reduce:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0";
/** The design's `btn-secondary`. */
const secondary = cn(
  buttonBase,
  "border-border-strong bg-surface shadow-card hover:border-input hover:bg-hover",
);

/**
 * Settings › Konto, as the design's frame `Innstillinger`: sign out on every
 * device, and the danger zone that deletes the account.
 */
export function AccountSetting() {
  return (
    <div className="flex flex-col gap-4">
      <SignOutEverywhere />
      <DeleteAccount />
    </div>
  );
}

/**
 * Ends every session at the API, then this browser's with the sign-out form,
 * which drops the cookies at once and goes to sign-in. The other devices are
 * out at their next refresh (an hour at most: the API revokes no access
 * token).
 */
function SignOutEverywhere() {
  const t = useTranslations("Settings.account.everywhere");
  const locale = useLocale();
  const { signOut } = useSignOut();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function run() {
    if (pending) return;
    setFailed(false);
    startTransition(async () => {
      let done = false;
      try {
        done = (await signOutEverywhereAction(locale)).status === "done";
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else: the network, or a
        // newer deploy; nothing was ended, as far as the page can tell.
        unstable_rethrow(error);
        console.error("Signing out everywhere failed.", error);
      }
      if (done) {
        signOut();
        // Until the next document arrives, the button goes on working.
        await new Promise<never>(() => {});
      }
      setFailed(true);
    });
  }

  return (
    <SettingsCard className="gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p id="sign-out-everywhere-title" className="text-sm font-semibold">
          {t("title")}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("hint")}</p>
        <p role="status" className="mt-2 text-xs text-destructive empty:hidden">
          {failed ? t("failed") : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={run}
        aria-disabled={pending || undefined}
        aria-describedby="sign-out-everywhere-title"
        className={cn(secondary, "self-start sm:self-auto")}
      >
        {pending ? (
          <Spinner aria-hidden="true" />
        ) : (
          <LogOut aria-hidden="true" />
        )}
        {pending ? t("pending") : t("submit")}
      </button>
    </SettingsCard>
  );
}

type DeleteError = Exclude<DeleteAccountResult["status"], "deleted">;

/**
 * The danger zone and its dialog (the design's `Dialoger`, "Slett tavla"):
 * red only here, the focus starts on Avbryt, Escape closes it. The password is
 * asked again; a wrong one keeps the dialog open with the error.
 */
function DeleteAccount() {
  const t = useTranslations("Settings.account.delete");
  const locale = useLocale();
  const { signOutDeleted } = useSignOut();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<DeleteError | null>(null);
  const [pending, startTransition] = useTransition();
  const passwordRef = useRef<HTMLInputElement>(null);

  function openChange(next: boolean) {
    // While the deletion is on its way, the dialog stays: its answer matters.
    if (pending) return;
    setOpen(next);
    if (!next) {
      setPassword("");
      setError(null);
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (password === "") {
      setError("required");
      passwordRef.current?.focus();
      return;
    }
    setError(null);
    const data = new FormData();
    data.set("password", password);
    data.set("locale", locale);
    startTransition(async () => {
      let result: DeleteAccountResult;
      try {
        result = await deleteAccountAction(data);
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action: the account may or may
        // not be gone.
        unstable_rethrow(error);
        console.error("Deleting the account failed.", error);
        result = { status: "unknown" };
      }
      if (result.status === "deleted") {
        signOutDeleted();
        await new Promise<never>(() => {});
      }
      setError(result.status as DeleteError);
      passwordRef.current?.focus();
      passwordRef.current?.select();
    });
  }

  const errorText = error && t(error);

  return (
    <div
      role="group"
      aria-labelledby="delete-account-title"
      className="flex flex-col gap-4 rounded-[14px] border border-[color-mix(in_srgb,var(--destructive-text)_45%,transparent)] bg-[color-mix(in_srgb,var(--destructive-tint)_55%,var(--surface))] p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-5"
    >
      <div>
        <h3
          id="delete-account-title"
          className="text-[15px]/5 font-semibold text-destructive"
        >
          {t("title")}
        </h3>
        <p className="mt-1 max-w-[440px] text-[13px]/[19px] text-pretty">
          {t("text")}
        </p>
      </div>
      <AlertDialogPrimitive.Root open={open} onOpenChange={openChange}>
        <AlertDialogPrimitive.Trigger
          className={cn(
            buttonBase,
            "self-start border-[color-mix(in_srgb,var(--destructive-text)_55%,transparent)] bg-transparent text-destructive hover:bg-destructive-tint sm:self-auto",
          )}
        >
          <Trash2 aria-hidden="true" />
          {t("open")}
        </AlertDialogPrimitive.Trigger>
        <AlertDialogPrimitive.Portal>
          <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
          <AlertDialogPrimitive.Content
            // While the deletion is on its way, Escape does not close the
            // dialog.
            onEscapeKeyDown={(event) => pending && event.preventDefault()}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[440px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[16px] border bg-surface text-foreground shadow-[0_28px_64px_-16px_rgba(16,24,40,.30),0_4px_12px_rgba(16,24,40,.08)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none dark:shadow-[0_30px_70px_-16px_rgba(0,0,0,.75)]"
          >
            <form method="post" noValidate onSubmit={submit}>
              <div className="flex items-start gap-3.5 px-6 pt-[22px]">
                <span className="flex size-10 flex-none items-center justify-center rounded-[12px] bg-destructive-tint text-destructive">
                  <Trash2 aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <AlertDialogPrimitive.Title className="text-lg/[26px] font-semibold tracking-[-0.01em]">
                    {t("dialogTitle")}
                  </AlertDialogPrimitive.Title>
                  <AlertDialogPrimitive.Description className="mt-1 text-sm/[21px] text-muted-foreground">
                    {t("dialogText")}
                  </AlertDialogPrimitive.Description>
                </div>
              </div>
              <div className="px-6 pt-[18px] pb-1">
                <PasswordInput
                  label={t("password")}
                  name="password"
                  autoComplete="current-password"
                  inputRef={passwordRef}
                  value={password}
                  required
                  readOnly={pending}
                  error={errorText ?? undefined}
                  onChange={(event) => {
                    setPassword(event.currentTarget.value);
                    setError(null);
                  }}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 px-6 pt-[18px] pb-[22px] sm:flex-row sm:justify-end">
                <AlertDialogPrimitive.Cancel
                  aria-disabled={pending || undefined}
                  onClick={(event) => pending && event.preventDefault()}
                  className={secondary}
                >
                  {t("cancel")}
                </AlertDialogPrimitive.Cancel>
                {/* A submit button, not the dialog's Action: that one closes
                    the dialog before the answer comes. */}
                <button
                  type="submit"
                  aria-disabled={pending || undefined}
                  className={cn(
                    buttonBase,
                    "border-transparent bg-[var(--destructive)] text-[var(--destructive-foreground)] hover:bg-[color-mix(in_srgb,var(--destructive)_86%,#000)]",
                  )}
                >
                  {pending && <Spinner aria-hidden="true" />}
                  {pending ? t("deleting") : t("confirm")}
                </button>
              </div>
            </form>
          </AlertDialogPrimitive.Content>
        </AlertDialogPrimitive.Portal>
      </AlertDialogPrimitive.Root>
    </div>
  );
}
