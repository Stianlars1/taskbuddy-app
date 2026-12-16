"use client";

import { Camera, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useRef } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Spinner } from "@/components/ui/spinner";
import { initials } from "@/lib/initials";
import type { NameField } from "@/lib/profile/name";
import { pictureMime } from "@/lib/profile/picture";
import type { Profile } from "@/lib/profile/profile";
import { cn } from "@/lib/utils";

import { PasswordInput } from "./password";
import { SettingsCard } from "./section";
import { type ProfileMessage, useProfile } from "./use-profile";

// Settings › Profil, as the design's frame `Innstillinger` has it, in a plain
// view made of the page's own parts: the picture with its two buttons, the
// names, the e-mail address as text (changing it is APP-4b, below the names).
// What it does is in use-profile.ts; this is only how it looks.

const buttonBase =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md border px-3.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface aria-disabled:cursor-wait active:scale-[0.97] motion-reduce:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0";
/** The design's `btn-secondary`. */
const secondary = cn(
  buttonBase,
  "border-border-strong bg-surface shadow-card hover:border-input hover:bg-hover",
);
/** The design's `btn-primary`. */
const primary = cn(
  buttonBase,
  "border-transparent bg-primary text-primary-foreground shadow-card hover:bg-primary/85",
);
/** The design's `btn-ghost`. */
const ghost = cn(buttonBase, "border-transparent hover:bg-hover");

const accept = Object.values(pictureMime).join(",");

/** One line under a group of controls, read out when it changes. */
function Status({
  message,
  text,
  className,
}: {
  message: ProfileMessage | null;
  text: string | null | undefined;
  className?: string;
}) {
  return (
    <p
      role="status"
      className={cn(
        "flex items-center gap-1.5 text-[13px]/[18px] empty:hidden",
        message?.kind === "error"
          ? "text-destructive"
          : "text-muted-foreground",
        className,
      )}
    >
      {message?.kind === "saved" && (
        <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
      )}
      {text}
    </p>
  );
}

export function ProfileSetting({ initial }: { initial: Profile }) {
  const t = useTranslations("Settings.profile");
  const formRef = useRef<HTMLFormElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { profile, names, picture } = useProfile(initial, {
    field: (field: NameField) => {
      const input = formRef.current?.elements.namedItem(field);
      if (input instanceof HTMLInputElement) input.focus();
    },
    choosePicture: () => chooseRef.current?.focus(),
  });

  const busy = picture.state !== "idle";
  const pictureText = picture.message && t(picture.message.key);
  const nameText = names.message && t(names.message.key);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    names.save();
  }

  const field = (name: NameField) => ({
    name,
    type: "text",
    autoComplete: name === "firstName" ? "given-name" : "family-name",
    value: names.values[name],
    error: names.errors[name] && t(`errors.${names.errors[name]}`),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      names.set(name, event.currentTarget.value),
    // Read-only, not disabled, while it is sent: the focus stays.
    readOnly: names.saving,
    required: true,
  });

  return (
    <SettingsCard>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-4">
          <Avatar className="size-18 shrink-0" aria-hidden="true">
            {profile.pictureUrl && (
              // A plain image: the signed link is the picture, for 7 days.
              <AvatarImage src={profile.pictureUrl} alt="" />
            )}
            <AvatarFallback className="bg-primary text-2xl font-semibold text-primary-foreground">
              {initials(profile)}
            </AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {/* The file control is this button: it opens the browser's
                  picker, from the keyboard as well. */}
              <button
                ref={chooseRef}
                type="button"
                aria-disabled={busy || undefined}
                className={secondary}
                onClick={() => {
                  if (!busy) fileRef.current?.click();
                }}
              >
                {picture.state === "preparing" ||
                picture.state === "uploading" ? (
                  <Spinner aria-hidden="true" />
                ) : (
                  <Camera aria-hidden="true" />
                )}
                {picture.state === "preparing" || picture.state === "uploading"
                  ? t("picture.uploading")
                  : t("picture.choose")}
              </button>
              {profile.pictureUrl && (
                <button
                  type="button"
                  aria-disabled={busy || undefined}
                  className={ghost}
                  onClick={() => void picture.remove()}
                >
                  {picture.state === "removing" && (
                    <Spinner aria-hidden="true" />
                  )}
                  {picture.state === "removing"
                    ? t("picture.removing")
                    : t("picture.remove")}
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("picture.hint")}</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={accept}
            hidden
            tabIndex={-1}
            aria-label={t("picture.choose")}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              // The same file can be chosen again after a refusal.
              event.currentTarget.value = "";
              if (file) void picture.upload(file);
            }}
          />
        </div>
        <Status message={picture.message} text={pictureText} />
      </div>

      <form
        ref={formRef}
        noValidate
        onSubmit={submit}
        aria-label={t("names")}
        className="flex flex-col gap-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <PasswordInput label={t("firstName")} {...field("firstName")} />
          <PasswordInput label={t("lastName")} {...field("lastName")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px]/4 font-medium">{t("email")}</span>
          <span className="text-sm break-all">{profile.email}</span>
          <span className="text-xs text-muted-foreground">
            {t("emailHint")}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-2 pt-1">
          <Status message={names.message} text={nameText} className="mr-auto" />
          <button type="button" className={ghost} onClick={names.reset}>
            {t("cancel")}
          </button>
          <button
            type="submit"
            aria-disabled={names.saving || undefined}
            className={primary}
          >
            {names.saving && <Spinner aria-hidden="true" />}
            {names.saving ? t("submitting") : t("submit")}
          </button>
        </div>
      </form>
    </SettingsCard>
  );
}

/**
 * Until the profile has come: said where it will be, not announced. It is on
 * every visit for a moment, and a status would be read out each time.
 */
export function ProfileLoading({ text }: { text: string }) {
  return (
    <SettingsCard>
      <p className="text-sm text-muted-foreground">{text}</p>
    </SettingsCard>
  );
}

/** When the API could not say who the user is: no form to fill in. */
export function ProfileUnavailable({ text }: { text: string }) {
  return (
    <SettingsCard>
      <p role="status" className="text-sm text-muted-foreground">
        {text}
      </p>
    </SettingsCard>
  );
}
