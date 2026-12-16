"use client";

import { useLocale } from "next-intl";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  changedNames,
  checkNames,
  type NameField,
  type NameFieldErrors,
  nameFields,
  type Names,
} from "@/lib/profile/name";
import type { PictureRefusal } from "@/lib/profile/picture";
import type { Profile } from "@/lib/profile/profile";
import {
  readProfileAction,
  removePictureAction,
  saveNamesAction,
  uploadPictureAction,
} from "@/server/settings/profile-actions";

import { preparePicture } from "./prepare-picture";

// What Settings › Profil does, apart from how it looks: the saved profile, the
// name form and the picture, and what each answer means. The view (profile.tsx)
// shows it; a new look replaces the view only.

/** The keys of the messages, in `Settings.profile`. */
export type ProfileMessageKey =
  | "saved"
  | "unchanged"
  | "busy"
  | "failed"
  | "unknown"
  | "picture.saved"
  | "picture.removed"
  | "picture.failed"
  | "picture.removeFailed"
  | "picture.unknown"
  | "picture.unknownUnread"
  | `picture.refused.${PictureRefusal}`;

/** A message for the user: a change is saved, or something went wrong. */
export type ProfileMessage = {
  kind: "saved" | "error";
  key: ProfileMessageKey;
};

export type PictureState = "idle" | "preparing" | "uploading" | "removing";

const namesOf = (profile: Profile): Names => ({
  firstName: profile.firstName,
  lastName: profile.lastName,
});

const refusalKey = (reason: PictureRefusal): ProfileMessageKey =>
  `picture.refused.${reason}`;

/**
 * `focus` is the view's: where the focus goes after an answer. The first
 * field with an error, or the button that chooses a picture once the one that
 * removed it is gone.
 */
export function useProfile(
  initial: Profile,
  focus: {
    field: (field: NameField) => void;
    choosePicture: () => void;
  },
) {
  const locale = useLocale();
  const router = useRouter();
  const [profile, setProfile] = useState(initial);
  const [values, setValues] = useState<Names>(namesOf(initial));
  const [errors, setErrors] = useState<NameFieldErrors>({});
  const [nameMessage, setNameMessage] = useState<ProfileMessage | null>(null);
  const [pictureMessage, setPictureMessage] = useState<ProfileMessage | null>(
    null,
  );
  const [pictureState, setPictureState] = useState<PictureState>("idle");
  const [savingNames, startNames] = useTransition();

  /** A saved change: the shell (the sidebar's picture and name) shows it too. */
  function saved(next: Profile) {
    setProfile(next);
    router.refresh();
  }

  /** The profile as the API has it, after an answer that never came. */
  async function readAgain(): Promise<Profile | null> {
    try {
      const result = await readProfileAction(locale);
      if (result.status !== "read") return null;
      saved(result.profile);
      return result.profile;
    } catch (error) {
      unstable_rethrow(error);
      return null;
    }
  }

  function showErrors(found: NameFieldErrors) {
    setErrors(found);
    const first = nameFields.find((field) => found[field]);
    if (first) focus.field(first);
  }

  function setName(field: NameField, value: string) {
    setValues((before) => ({ ...before, [field]: value }));
    // A field typed in again has no error until it is sent again.
    setErrors((before) => {
      const rest = { ...before };
      delete rest[field];
      return rest;
    });
    setNameMessage(null);
  }

  function resetNames() {
    setValues(namesOf(profile));
    setErrors({});
    setNameMessage(null);
  }

  function saveNames() {
    if (savingNames) return;
    setNameMessage(null);
    const found = checkNames(values);
    if (Object.keys(found).length > 0) return showErrors(found);
    setErrors({});
    const patch = changedNames(namesOf(profile), values);
    if (Object.keys(patch).length === 0) {
      setValues(namesOf(profile));
      setNameMessage({ kind: "saved", key: "unchanged" });
      return;
    }

    const data = new FormData();
    for (const [field, value] of Object.entries(patch)) data.set(field, value);
    data.set("locale", locale);
    startNames(async () => {
      let result;
      try {
        result = await saveNamesAction(data);
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else: no answer.
        unstable_rethrow(error);
        result = { status: "unknown" } as const;
      }
      if (result.status === "saved") {
        saved(result.profile);
        setValues(namesOf(result.profile));
        setNameMessage({ kind: "saved", key: "saved" });
      } else if (result.status === "refused") {
        showErrors(result.fieldErrors);
      } else if (result.status === "unknown") {
        const now = await readAgain();
        if (!now) {
          setNameMessage({ kind: "error", key: "unknown" });
        } else if (Object.keys(changedNames(namesOf(now), values)).length) {
          setNameMessage({ kind: "error", key: "failed" });
        } else {
          setValues(namesOf(now));
          setNameMessage({ kind: "saved", key: "saved" });
        }
      } else {
        setNameMessage({ kind: "error", key: result.status });
      }
    });
  }

  async function uploadPicture(file: File) {
    if (pictureState !== "idle") return;
    setPictureMessage(null);
    setPictureState("preparing");
    try {
      const prepared = await preparePicture(file);
      if (prepared.kind === "refused") {
        setPictureMessage({ kind: "error", key: refusalKey(prepared.reason) });
        return;
      }
      setPictureState("uploading");
      const data = new FormData();
      data.set("picture", prepared.picture);
      data.set("locale", locale);
      let result;
      try {
        result = await uploadPictureAction(data);
      } catch (error) {
        unstable_rethrow(error);
        result = { status: "unknown" } as const;
      }
      if (result.status === "saved") {
        saved(result.profile);
        setPictureMessage({ kind: "saved", key: "picture.saved" });
      } else if (result.status === "refused") {
        setPictureMessage({ kind: "error", key: refusalKey(result.reason) });
      } else if (result.status === "unknown") {
        const now = await readAgain();
        setPictureMessage({
          kind: "error",
          key: now ? "picture.unknown" : "picture.unknownUnread",
        });
      } else {
        setPictureMessage({ kind: "error", key: "picture.failed" });
      }
    } finally {
      setPictureState("idle");
    }
  }

  async function removePicture() {
    if (pictureState !== "idle") return;
    setPictureMessage(null);
    setPictureState("removing");
    try {
      let result;
      try {
        result = await removePictureAction(locale);
      } catch (error) {
        unstable_rethrow(error);
        result = { status: "unknown" } as const;
      }
      if (result.status === "removed") {
        saved({ ...profile, pictureUrl: null });
        setPictureMessage({ kind: "saved", key: "picture.removed" });
        // The remove button is gone: the focus goes to its neighbour.
        focus.choosePicture();
      } else if (result.status === "unknown") {
        const now = await readAgain();
        if (now && !now.pictureUrl) focus.choosePicture();
        setPictureMessage({
          kind: "error",
          key: now ? "picture.unknown" : "picture.unknownUnread",
        });
      } else {
        setPictureMessage({
          kind: "error",
          key:
            result.status === "busy"
              ? refusalKey("accountBusy")
              : "picture.removeFailed",
        });
      }
    } finally {
      setPictureState("idle");
    }
  }

  return {
    profile,
    names: {
      values,
      errors,
      message: nameMessage,
      saving: savingNames,
      set: setName,
      save: saveNames,
      reset: resetNames,
    },
    picture: {
      state: pictureState,
      message: pictureMessage,
      upload: uploadPicture,
      remove: removePicture,
    },
  };
}
