// Checks on what the panel sends before any of it reaches git: no value may be read as an option.
import { GitError } from './git-runner.ts'

const isControl = (ch: string): boolean => {
  const code = ch.charCodeAt(0)
  return code < 0x20 || code === 0x7f
}

/** Whether any character of text matches the predicate. */
const some = (text: string, test: (ch: string) => boolean): boolean => [...text].some(test)

// Characters git forbids in a ref name (whitespace and control characters are checked separately).
const REF_FORBIDDEN = '~^:?*[\\'

/** A branch or tag name somebody typed. */
export const assertRefName = (name: unknown, what = 'name'): string => {
  if (typeof name !== 'string' || name.trim() === '') throw new GitError(`Missing ${what}`)
  const refused =
    name.startsWith('-') ||
    name.includes('..') ||
    name.endsWith('.lock') ||
    /\s/.test(name) ||
    some(name, (ch) => isControl(ch) || REF_FORBIDDEN.includes(ch))
  if (refused) throw new GitError(`Invalid ${what}: ${name}`)
  return name
}

/** A commit hash, a ref name or a range such as HEAD..topic. */
export const assertRev = (rev: unknown): string => {
  const usable =
    typeof rev === 'string' &&
    rev !== '' &&
    !rev.startsWith('-') &&
    !/\s/.test(rev) &&
    !some(rev, (ch) => ch.charCodeAt(0) < 0x20)
  if (!usable) throw new GitError(`Invalid revision: ${String(rev)}`)
  return rev
}

/** Paths always follow `--` in a command; they must still be a list of non-empty strings. */
export const assertPaths = (paths: unknown): string[] => {
  const valid = Array.isArray(paths) && paths.every((p) => typeof p === 'string' && p !== '')
  if (!valid) throw new GitError('Invalid path list')
  return paths as string[]
}

const STASH_ENTRY = /^stash@\{\d{1,5}\}$/

/** Only "stash@{n}" names a stash entry. */
export const assertStash = (ref: unknown): string => {
  if (typeof ref === 'string' && STASH_ENTRY.test(ref)) return ref
  throw new GitError('Invalid stash entry')
}

export const OPERATIONS = ['merge', 'rebase', 'am', 'cherry-pick', 'revert'] as const
