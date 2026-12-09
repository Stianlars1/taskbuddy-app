import type { LaneTone } from "@/lib/board/columns";
import { cn } from "@/lib/utils";

// The design's status icons: 16 by 16, drawn in the text colour.
const shapes: Record<LaneTone, React.ReactNode> = {
  created: <circle cx="8" cy="8" r="6" strokeDasharray="2.4 2.1" />,
  pending: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v3.2l2 1.2" />
    </>
  ),
  progress: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" stroke="none" />
    </>
  ),
  hold: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M6.5 6v4M9.5 6v4" />
    </>
  ),
  done: (
    <>
      <circle cx="8" cy="8" r="6.6" fill="currentColor" stroke="none" />
      <path d="m5.3 8.3 1.8 1.8 3.6-3.8" className="stroke-surface" />
    </>
  ),
};

export const statusColour: Record<LaneTone, string> = {
  created: "text-st-created",
  pending: "text-st-pending",
  progress: "text-st-progress",
  hold: "text-st-hold",
  done: "text-st-done",
};

/** Decoration: the lane's name says the same in words. */
export function StatusIcon({
  tone,
  className,
}: {
  tone: LaneTone;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-4 shrink-0", statusColour[tone], className)}
    >
      {shapes[tone]}
    </svg>
  );
}
