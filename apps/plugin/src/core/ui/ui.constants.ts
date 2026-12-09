// Sizes and lookup tables shared by the panel and the merge editor.
import type { Operation } from '#src/core/shared/git.types.ts'

/** Height of a log row; the virtual list depends on every row having it. */
export const LOG_ROW_H = 26
/** Height of a diff line, likewise fixed for virtual scrolling. */
export const DIFF_ROW_H = 20
/** Width of one graph lane. */
export const LANE_W = 14
/** Lanes drawn before the graph column stops growing. */
export const MAX_LANES = 24

/** Lane colours: saturated enough to read on dark and light themes, distinct at a glance. */
export const LANE_COLORS = [
  '#e0a82e',
  '#9d6ff0',
  '#26a69a',
  '#ef6c4d',
  '#4f8ff7',
  '#5fb04a',
  '#e05fa8',
  '#c98a3c',
  '#2fa8d4',
  '#8a8ae6',
]

export const STATUS_NAMES: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  U: 'Conflict',
  '?': 'Unversioned',
  T: 'Type changed',
}

export const OP_TITLES: Record<Operation, string> = {
  merge: 'Merge',
  rebase: 'Rebase',
  am: 'git am',
  'cherry-pick': 'Cherry-pick',
  revert: 'Revert',
}

/** Storage keys of panel preferences kept in localStorage. */
export const PREF_KEYS = {
  follow: 'gittrace.follow',
  lastPicked: 'gittrace.lastPicked',
  stashesOpen: 'gittrace.stashesOpen',
  sizes: 'gittrace.sizes',
  boardBase: 'gittrace.boardBase',
} as const
