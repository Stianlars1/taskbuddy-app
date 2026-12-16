"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { Link } from "@/i18n/navigation";
import { type FieldErrorCode, signInSchema } from "@/lib/auth-forms";
import { signInAction } from "@/server/auth/actions";

import {
  type AlertTexts,
  FormAlert,
  ForgetWhenHidden,
  PlaceFields,
  SubmitButton,
  TextField,
} from "./form-parts";
import { useAuthForm } from "./use-auth-form";

type SignInFormProps = {
  texts: {
    email: string;
    emailPlaceholder: string;
    password: string;
    passwordPlaceholder: string;
    /** The link to ask for a reset link. */
    forgotPassword: string;
    submit: string;
    submitting: string;
    errors: Record<
      Extract<FieldErrorCode, "emailInvalid" | "passwordRequired">,
      string
    >;
    alerts: AlertTexts;
  };
};

export function SignInForm(props: SignInFormProps) {
  return (
    <ForgetWhenHidden>
      <Form {...props} />
    </ForgetWhenHidden>
  );
}

function Form({ texts }: SignInFormProps) {
  const { formAction, submitWith, pending, alert, alertRef, errors, values } =
    useAuthForm(signInAction);
  // No default values: the inputs have their own. React Hook Form would put its
  // values over those of a form that was posted before the page was hydrated.
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(signInSchema),
    errors,
  });
  const errorIn = (field: "email" | "password") => {
    const code = formState.errors[field]?.message;
    return code && texts.errors[code as keyof typeof texts.errors];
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
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          label={texts.email}
          placeholder={texts.emailPlaceholder}
          defaultValue={values?.email}
          error={errorIn("email")}
          {...register("email")}
        />
        <TextField
          type="password"
          autoComplete="current-password"
          label={texts.password}
          placeholder={texts.passwordPlaceholder}
          error={errorIn("password")}
          {...register("password")}
        />
        <SubmitButton
          pending={pending}
          label={texts.submit}
          pendingLabel={texts.submitting}
        />
        {/* Not asked for in advance, as sign-up (next-param.tsx): what is on
            its way when the form signs the user in would meet the gate. */}
        <Link
          href="/forgot-password"
          prefetch={false}
          className="self-center rounded-[2px] text-sm leading-normal text-accent-foreground underline underline-offset-3 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {texts.forgotPassword}
        </Link>
      </form>
    </>
  );
}
