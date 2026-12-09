// Sizes, colours and label tables shared by the panel and the editor tabs.
import type { Operation } from '#src/core/shared/git.types.ts'

/** Pixel height of a log row; the virtual list needs every row to be exactly this tall. */
export const LOG_ROW_H = 26
/** Pixel height of a diff line; fixed for the same reason. */
export const DIFF_ROW_H = 20
/** Pixel width of one lane of the commit graph. */
export const LANE_W = 14
/** The graph column stops growing after this many lanes. */
export const MAX_LANES = 24

/** Colours of graph lanes and avatars: readable on dark and light themes, easy to tell apart. */
export const LANE_COLORS = [
  '#dba23a',
  '#a47ee8',
  '#2cb1a4',
  '#e9714f',
  '#5a96f4',
  '#68b852',
  '#d968a6',
  '#c08c44',
  '#35afdb',
  '#9094e2',
]

/** Display names of git's one-letter file states. */
export const STATUS_NAMES: Record<string, string> = Object.fromEntries([
  ['A', 'Added'],
  ['M', 'Modified'],
  ['D', 'Deleted'],
  ['R', 'Renamed'],
  ['C', 'Copied'],
  ['U', 'Conflict'],
  ['?', 'Unversioned'],
  ['T', 'Type changed'],
])

/** Headings for the operation a repository is in the middle of. */
export const OP_TITLES = Object.fromEntries([
  ['merge', 'Merge'],
  ['rebase', 'Rebase'],
  ['am', 'git am'],
  ['cherry-pick', 'Cherry-pick'],
  ['revert', 'Revert'],
]) as Record<Operation, string>

/** localStorage keys of the panel preferences. */
export const PREF_KEYS = {
  follow: 'gittrace.follow',
  lastPicked: 'gittrace.lastPicked',
  stashesOpen: 'gittrace.stashesOpen',
  sizes: 'gittrace.sizes',
  boardBase: 'gittrace.boardBase',
} as const
