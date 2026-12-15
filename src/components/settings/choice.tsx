"use client";

import { RadioGroup } from "radix-ui";
import { type ComponentProps, type KeyboardEvent, useRef } from "react";

const arrows = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * A radix radio group where an arrow key always chooses the radio it moves
 * to, as a WAI-ARIA radio group does.
 *
 * Radix chooses on focus only while it counts an arrow key as down (from its
 * keydown to its keyup), but moves the focus in a timeout after the keydown:
 * a press whose keyup comes first (a quick tap, or Playwright) moves the focus
 * and chooses nothing. So after radix's move (a timeout queued after its
 * own), the radio that got the focus is chosen here, unless radix did it.
 */
export function ChoiceGroup({
  onKeyDown,
  onClickCapture,
  ...props
}: ComponentProps<typeof RadioGroup.Root>) {
  // A click on a radio since the last arrow key: radix chose.
  const clicked = useRef(false);

  return (
    <RadioGroup.Root
      {...props}
      onClickCapture={(event) => {
        onClickCapture?.(event);
        clicked.current = true;
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (!arrows.has(event.key)) return;
        const group = event.currentTarget;
        const before = document.activeElement;
        clicked.current = false;
        // The radio's own keydown (radix's focus move) ran before this one,
        // so its timeout comes first.
        setTimeout(() => {
          const now = document.activeElement;
          if (clicked.current || now === before) return;
          if (
            now instanceof HTMLElement &&
            now.getAttribute("role") === "radio" &&
            group.contains(now)
          ) {
            now.click();
          }
        });
      }}
    />
  );
}
