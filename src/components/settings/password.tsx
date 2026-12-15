"use client";

import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import {
  type SubmitEvent,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";

import { Spinner } from "@/components/ui/spinner";
import {
  checkPasswordChange,
  type PasswordChange,
  type PasswordField,
  type PasswordFieldErrors,
} from "@/lib/password-change";
import { cn } from "@/lib/utils";
import { changePasswordAction } from "@/server/settings/account-actions";

import { SettingsCard } from "./section";

const fields: PasswordField[] = [
  "currentPassword",
  "newPassword",
  "repeatPassword",
];
const empty: PasswordChange = {
  currentPassword: "",
  newPassword: "",
  repeatPassword: "",
};

type Message = { kind: "saved" | "error"; text: string } | null;

/** The design's field: a label above a 40 px input, its message below. */
export function PasswordInput({
  label,
  error,
  inputRef,
  className,
  ...input
}: React.ComponentProps<"input"> & {
  label: string;
  error?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px]/4 font-medium">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="password"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/25 md:text-sm"
        {...input}
      />
      {error && (
        // An alert as well: an error on the field that already has the
        // focus gets no focus move to be read with.
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Settings › Passord, as the design's frame `Innstillinger`: the current
 * password, the new one twice. The rules (the section's description) are
 * checked here before anything is sent, then by the server action and the API.
 * After a change this device stays signed in with a new session; the API signs
 * the others out.
 */
export function PasswordSetting() {
  const t = useTranslations("Settings.password");
  const locale = useLocale();
  const [values, setValues] = useState<PasswordChange>(empty);
  const [errors, setErrors] = useState<PasswordFieldErrors>({});
  const [message, setMessage] = useState<Message>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  /** Shows the errors and puts the focus on the first field with one. */
  function show(found: PasswordFieldErrors) {
    setErrors(found);
    const first = fields.find((field) => found[field]);
    const input = first && formRef.current?.elements.namedItem(first);
    if (input instanceof HTMLInputElement) input.focus();
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setMessage(null);
    const found = checkPasswordChange(values);
    if (Object.keys(found).length > 0) return show(found);
    setErrors({});

    const data = new FormData();
    for (const field of fields) data.set(field, values[field]);
    data.set("locale", locale);
    startTransition(async () => {
      let result;
      try {
        result = await changePasswordAction(data);
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action: the password may or
        // may not have been changed.
        unstable_rethrow(error);
        console.error("Changing the password failed.", error);
        setMessage({ kind: "error", text: t("unknown") });
        return;
      }
      if (result.status === "saved") {
        setValues(empty);
        setMessage({ kind: "saved", text: t("saved") });
      } else if (result.status === "refused") {
        show(result.fieldErrors);
      } else if (result.status === "unknown") {
        setMessage({ kind: "error", text: t("unknown") });
      } else {
        setMessage({ kind: "error", text: t("failed") });
      }
    });
  }

  const field = (name: PasswordField) => ({
    name,
    value: values[name],
    error: errors[name] && t(`errors.${errors[name]}`),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = event.currentTarget;
      setValues((before) => ({ ...before, [name]: value }));
      // A field that is typed in again has no error until it is sent again.
      setErrors((before) => {
        const rest = { ...before };
        delete rest[name];
        return rest;
      });
    },
    // Read-only, not disabled, while it is sent: the focus stays.
    readOnly: pending,
    required: true,
  });

  return (
    <SettingsCard>
      {/* method="post": without JavaScript the browser must never put the
          passwords in an address. Nothing handles such a post: the page is
          only shown again. */}
      <form
        ref={formRef}
        method="post"
        noValidate
        onSubmit={submit}
        aria-labelledby="password-heading"
        className="flex flex-col gap-4"
      >
        <PasswordInput
          label={t("current")}
          autoComplete="current-password"
          {...field("currentPassword")}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <PasswordInput
            label={t("new")}
            placeholder={t("newPlaceholder")}
            autoComplete="new-password"
            {...field("newPassword")}
          />
          <PasswordInput
            label={t("repeat")}
            autoComplete="new-password"
            {...field("repeatPassword")}
          />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 pt-1">
          <p
            role="status"
            className={cn(
              "mr-auto flex items-center gap-1.5 text-[13px]/[18px] empty:hidden",
              message?.kind === "error"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {message?.kind === "saved" && (
              <Check aria-hidden="true" className="size-4 text-success" />
            )}
            {message?.text}
          </p>
          <button
            type="submit"
            aria-disabled={pending || undefined}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-3.5 text-sm font-medium whitespace-nowrap shadow-card outline-none hover:border-input hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface active:scale-[0.97] aria-disabled:cursor-wait motion-reduce:active:scale-100"
          >
            {pending && <Spinner aria-hidden="true" />}
            {pending ? t("submitting") : t("submit")}
          </button>
        </div>
      </form>
    </SettingsCard>
  );
}
