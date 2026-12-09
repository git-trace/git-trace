// Checks on what the panel sends before any of it reaches git: nothing may be read as an option.
import { GitError } from './git-runner.ts'

/** Branch and tag names a person typed. */
export const assertRefName = (name: unknown, what = 'name'): string => {
  if (typeof name !== 'string' || !name.trim()) throw new GitError(`Missing ${what}`)
  if (name.startsWith('-')) throw new GitError(`Invalid ${what}: ${name}`)
  // eslint-disable-next-line no-control-regex -- ref names must not carry control characters
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(name) || name.includes('..') || name.endsWith('.lock')) {
    throw new GitError(`Invalid ${what}: ${name}`)
  }
  return name
}

/** A commit hash, a ref name or a range such as HEAD..topic. */
export const assertRev = (rev: unknown): string => {
  // eslint-disable-next-line no-control-regex -- revisions must not carry control characters
  if (typeof rev !== 'string' || !rev || rev.startsWith('-') || /[\s\x00-\x1f]/.test(rev)) {
    throw new GitError(`Invalid revision: ${String(rev)}`)
  }
  return rev
}

/** Paths always go after `--`; still refuse anything that is not a non-empty string. */
export const assertPaths = (paths: unknown): string[] => {
  if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string' || !p))
    throw new GitError('Invalid path list')
  return paths as string[]
}

/** "stash@{2}": the only stash names accepted. */
export const assertStash = (ref: unknown): string => {
  if (typeof ref !== 'string' || !/^stash@\{\d{1,5}\}$/.test(ref))
    throw new GitError('Invalid stash entry')
  return ref
}

export const OPERATIONS = ['merge', 'rebase', 'am', 'cherry-pick', 'revert'] as const
