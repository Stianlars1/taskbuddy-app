"use client";

import { unstable_rethrow } from "next/navigation";
import { useSyncExternalStore } from "react";

import type { Locale } from "@/i18n/routing";
import { saveLanguageAction } from "@/server/settings/profile-actions";

// The language chosen in the app, saved on the account as well: the API
// writes its mails in it. The page changes language at once;
// the save runs beside it and its failure changes nothing on screen, it is
// only said (Settings › Språk). Kept in the module, not in a component: the
// page in the other language is a new tree, and this outlives it.

export type LanguageSaveState = "idle" | "saving" | "saved" | "failed";

let state: LanguageSaveState = "idle";
const listeners = new Set<() => void>();

function set(next: LanguageSaveState) {
  state = next;
  for (const listener of listeners) listener();
}

/** The language to save next, when a save is running: only the last counts. */
let wanted: Locale | null = null;
let running = false;

async function run() {
  running = true;
  try {
    while (wanted) {
      const language = wanted;
      wanted = null;
      let saved = false;
      try {
        saved = (await saveLanguageAction(language)).status === "saved";
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else: not saved.
        unstable_rethrow(error);
      }
      // A newer choice is sent next; its answer is the one to show.
      if (!wanted) set(saved ? "saved" : "failed");
    }
  } finally {
    running = false;
  }
}

/** Saves the language on the account, one save at a time, the last one last. */
export function saveLanguage(language: Locale): void {
  wanted = language;
  set("saving");
  if (!running) void run();
}

/**
 * The language shown, chosen again: saved again when its save failed, so the
 * user can try again; nothing otherwise.
 */
export function saveLanguageAgain(language: Locale): void {
  if (state === "failed") saveLanguage(language);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLanguageSave(): LanguageSaveState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => "idle",
  );
}
