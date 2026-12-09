// What the panel should show when a command or an editor tab asks for a view.

/** What the panel should show, asked for by a palette command or the merge editor. */
export type ViewRequest = {
  tab?: 'log' | 'changes' | 'board'
  switcher?: boolean
  select?: 'first'
  conflicts?: boolean
  repo?: string
  /** Selects this commit in the log. */
  commit?: string
  /** Brings the panel forward (asked from an editor tab). */
  reveal?: boolean
}
