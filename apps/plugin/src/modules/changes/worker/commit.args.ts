// Pure parts of a commit: cleaning the message and building the git argument list.

/** The message as typed, trimmed; anything that is not text counts as empty. */
export const cleanMessage = (raw: unknown): string => String(raw ?? '').trim()

export type CommitFlags = { all?: boolean; amend?: boolean }

/**
 * Arguments for `git commit`. A message is fed through stdin so its length and characters are
 * not limited by the command line; without one (amend only) git keeps the old message.
 */
export const commitArgv = (flags: CommitFlags, hasMessage: boolean): string[] => {
  const argv = ['commit']
  if (flags.all) argv.push('--all')
  if (flags.amend) argv.push('--amend')
  argv.push(hasMessage ? '--file=-' : '--no-edit')
  return argv
}
