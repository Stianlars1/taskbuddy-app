import { cn } from "@/lib/utils";

/** The small mark of a board: three bars, as lanes of falling height. */
export function BoardIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-5 shrink-0 grid-cols-3 items-start gap-0.5 rounded-[5px] bg-primary p-1",
        className,
      )}
    >
      <i className="block h-2.5 rounded-[1px] bg-white/85" />
      <i className="block h-[7px] rounded-[1px] bg-white/85" />
      <i className="block h-1 rounded-[1px] bg-white/85" />
    </span>
  );
}
