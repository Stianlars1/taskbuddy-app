"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck } from "lucide-react";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { forgotPasswordSchema } from "@/lib/auth-forms";
import { forgotPasswordAction } from "@/server/auth/password-actions";

import {
  type AlertText,
  type AlertTexts,
  FormAlert,
  ForgetWhenHidden,
  PlaceFields,
  SubmitButton,
  TextField,
} from "./form-parts";
import { useAuthForm } from "./use-auth-form";

type ForgotFormProps = {
  texts: {
    email: string;
    emailPlaceholder: string;
    submit: string;
    submitting: string;
    emailInvalid: string;
    /** The same for every address: whether it has an account is not told. */
    sent: AlertText;
    /** This form is only ever told `unavailable` or `outdated`. */
    alerts: AlertTexts;
  };
};

export function ForgotForm(props: ForgotFormProps) {
  return (
    <ForgetWhenHidden>
      <Form {...props} />
    </ForgetWhenHidden>
  );
}

function Form({ texts }: ForgotFormProps) {
  const {
    formAction,
    submitWith,
    pending,
    alert,
    alertRef,
    done,
    errors,
    values,
  } = useAuthForm(forgotPasswordAction);
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    errors,
  });
  const invalid = Boolean(formState.errors.email);

  // As an alert (use-auth-form.ts): someone who does not see the notice hears
  // it, also when the same one comes back after the form was sent again.
  const sentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) sentRef.current?.focus();
  }, [done]);

  return (
    <>
      {done && (
        <Alert
          ref={sentRef}
          tabIndex={-1}
          role="status"
          className="gap-x-3 border-border-strong bg-surface px-3.5 py-3 leading-[1.45] outline-none focus-visible:ring-3 focus-visible:ring-ring/30 has-[>svg]:gap-x-3"
        >
          <CircleCheck
            aria-hidden="true"
            strokeWidth={1.75}
            className="text-success"
          />
          <AlertTitle className="font-semibold">{texts.sent.title}</AlertTitle>
          <AlertDescription className="text-pretty text-muted-foreground">
            {texts.sent.description}
          </AlertDescription>
        </Alert>
      )}
      {alert && <FormAlert ref={alertRef} alert={alert} texts={texts.alerts} />}
      <form
        action={formAction}
        onSubmit={submitWith(handleSubmit)}
        noValidate
        className="flex flex-col gap-4"
      >
        <PlaceFields />
        <TextField
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          label={texts.email}
          placeholder={texts.emailPlaceholder}
          defaultValue={values?.email}
          error={invalid ? texts.emailInvalid : undefined}
          {...register("email")}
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
