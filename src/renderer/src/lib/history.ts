/**
 * Undo/redo stack. Each entry knows how to undo and redo itself; recording a new entry drops
 * whatever could still be redone. Shared by every board edit (pages now, ink later).
 */

export interface HistoryEntry {
  /** What the edit was, for debugging and future menus ("Delete pages"). */
  label: string
  undo: () => void
  redo: () => void
}

/** Edits kept for undo; older ones are forgotten. */
export const HISTORY_LIMIT = 100

export class History {
  private done: HistoryEntry[] = []
  private undone: HistoryEntry[] = []

  constructor(readonly limit = HISTORY_LIMIT) {}

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  push(entry: HistoryEntry): void {
    this.done.push(entry)
    if (this.done.length > this.limit) this.done.shift()
    this.undone = []
  }

  /** Undoes the last edit. Returns it, or `null` if there was nothing to undo. */
  undo(): HistoryEntry | null {
    const entry = this.done.pop()
    if (!entry) return null
    entry.undo()
    this.undone.push(entry)
    return entry
  }

  /** Redoes the last undone edit. Returns it, or `null` if there was nothing to redo. */
  redo(): HistoryEntry | null {
    const entry = this.undone.pop()
    if (!entry) return null
    entry.redo()
    this.done.push(entry)
    return entry
  }

  clear(): void {
    this.done = []
    this.undone = []
  }
}
