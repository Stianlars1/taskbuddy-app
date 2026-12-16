"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import {
  type FieldErrorCode,
  type ResetPasswordField,
  resetPasswordSchema,
} from "@/lib/auth-forms";
import { resetPasswordAction } from "@/server/auth/password-actions";

import {
  type AlertTexts,
  FormAlert,
  ForgetWhenHidden,
  PlaceFields,
  SubmitButton,
  TextField,
} from "./form-parts";
import { useAuthForm } from "./use-auth-form";

type ResetErrorCode = Extract<
  FieldErrorCode,
  | "passwordTooShort"
  | "passwordTooSimple"
  | "passwordTooLong"
  | "repeatMismatch"
  | "passwordUnchanged"
>;

type ResetFormProps = {
  texts: {
    password: string;
    passwordPlaceholder: string;
    /** The rules, shown before anything is sent. */
    passwordHint: string;
    repeatPassword: string;
    submit: string;
    submitting: string;
    errors: Record<ResetErrorCode, string>;
    /** This form is only ever told `unavailable` or `outdated`. */
    alerts: AlertTexts;
  };
};

/**
 * The new password, twice. The token is not here: the server action reads it
 * from its cookie (src/server/auth/reset-token.ts).
 */
export function ResetForm(props: ResetFormProps) {
  return (
    <ForgetWhenHidden>
      <Form {...props} />
    </ForgetWhenHidden>
  );
}

function Form({ texts }: ResetFormProps) {
  const { formAction, submitWith, pending, alert, alertRef, errors } =
    useAuthForm(resetPasswordAction);
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(resetPasswordSchema),
    errors,
  });
  const errorIn = (field: ResetPasswordField) => {
    const code = formState.errors[field]?.message;
    return code && texts.errors[code as ResetErrorCode];
  };

  return (
    <>
      {alert && <FormAlert ref={alertRef} alert={alert} texts={texts.alerts} />}
      <form
        action={formAction}
        onSubmit={submitWith(handleSubmit)}
        noValidate
        className="flex flex-col gap-4"
      >
        <PlaceFields />
        <TextField
          type="password"
          autoComplete="new-password"
          label={texts.password}
          placeholder={texts.passwordPlaceholder}
          hint={texts.passwordHint}
          error={errorIn("password")}
          {...register("password")}
        />
        <TextField
          type="password"
          autoComplete="new-password"
          label={texts.repeatPassword}
          error={errorIn("repeatPassword")}
          {...register("repeatPassword")}
        />
        <SubmitButton
          pending={pending}
          label={texts.submit}
          pendingLabel={texts.submitting}
        />
      </form>
    </>
  );
}
