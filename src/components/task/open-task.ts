// Opening a task from outside the board: the search palette is in the layout,
// the task panel in the board's page, and neither renders the other. The panel
// says here that it is on the page, so that it is asked before the address
// changes under it: it may hold changes that are not saved, and an entry in
// the history that has to go first.

export type TaskTarget = {
  taskId: number;
  /** Whether the task opens on the board that is shown now. */
  onThisBoard: boolean;
};

type Opener = (target: TaskTarget, go: () => void) => void;

let panel: Opener | null = null;

/** The panel on the page takes over opening. Returns the way to end that. */
export function opensThroughPanel(opener: Opener): () => void {
  panel = opener;
  return () => {
    if (panel === opener) panel = null;
  };
}

/**
 * Opens a task with `go`, which changes the address: at once, or when the
 * panel on the page lets go of the task it shows. It may never be called, when
 * the user keeps their changes or the task is open already.
 */
export function openTaskFrom(target: TaskTarget, go: () => void): void {
  if (panel) panel(target, go);
  else go();
}
