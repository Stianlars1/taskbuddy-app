import { cn } from "@/lib/utils";

/** Where the text's editor comes, while its code loads. */
export function TextLoading({ className }: { className?: string }) {
  return (
    <div
      aria-busy="true"
      data-task-text-loading=""
      className={cn(
        "min-h-[9.5rem] animate-pulse rounded-lg border border-input bg-muted/40 max-md:min-h-[11.5rem]",
        className,
      )}
    />
  );
}
