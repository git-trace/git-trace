// Turns git's log, show and diff output into plain data: ref decorations, commit records, commit
// details, the changed-file list and per-file line counts.
import { FS, RS } from '../../../core/worker/git-format.ts'
import type { ChangedFile, Commit, Ref } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'

const HEAD_ARROW = 'HEAD -> '
const TAG_LABEL = 'tag: '
const HEADS_DIR = 'refs/heads/'
const REMOTES_DIR = 'refs/remotes/'
const TAGS_DIR = 'refs/tags/'

/** What follows `prefix` in `full`, or null when `full` does not start with it. */
const afterPrefix = (full: string, prefix: string): string | null =>
  full.startsWith(prefix) ? full.slice(prefix.length) : null

/** One entry of a `%D` list written with --decorate=full; null for entries that name nothing. */
const refFromEntry = (entry: string): Ref | null => {
  let label = entry.trim()
  if (label === '') return null
  if (label === 'HEAD') return { type: 'head', name: 'HEAD' }

  const onBranch = label.startsWith(HEAD_ARROW)
  if (onBranch) label = label.slice(HEAD_ARROW.length)
  const bare = afterPrefix(label, TAG_LABEL) ?? label

  const branch = afterPrefix(bare, HEADS_DIR)
  if (branch !== null) return { type: 'local', name: branch, current: onBranch }
  const tracking = afterPrefix(bare, REMOTES_DIR)
  if (tracking !== null)
    return tracking.endsWith('/HEAD') ? null : { type: 'remote', name: tracking }
  const tag = afterPrefix(bare, TAGS_DIR)
  if (tag !== null) return { type: 'tag', name: tag }
  return { type: 'other', name: bare }
}

/** The refs of a commit from the text of its `%D` field, e.g. "HEAD -> refs/heads/main, tag: refs/tags/v1". */
export const parseDecoration = (decoration: string): Ref[] =>
  (decoration === '' ? [] : decoration.split(', '))
    .map(refFromEntry)
    .filter((ref): ref is Ref => ref !== null)

const toMillis = (seconds: string): number => Number(seconds) * 1000
const splitHashes = (field: string | undefined): string[] =>
  (field ?? '').split(' ').filter(Boolean)

// Each record is introduced by a record separator, so a record's own trailing newline is the only
// thing git adds after it. Subject last: it is the one free-text field.
export const LOG_FORMAT = '%x1e' + ['%an', '%ae', '%at', '%H', '%P', '%D', '%s'].join('%x1f')

export const parseLog = (out: string): Commit[] => {
  const commits: Commit[] = []
  for (const chunk of out.split(RS)) {
    const [author, email, authored, hash, parents, decoration, subject] = chunk.split(FS)
    // The text before the first separator is empty; a record without a full hash is not a commit.
    if (hash === undefined || hash.length < 7) continue
    commits.push({
      hash,
      parents: splitHashes(parents),
      author,
      email,
      time: toMillis(authored),
      refs: parseDecoration(decoration ?? ''),
      subject: (subject ?? '').replace(/\n+$/, ''),
    })
  }
  return commits
}

// The message comes last because it may span several lines.
export const DETAILS_FORMAT = [
  '%H',
  '%at',
  '%an',
  '%ae',
  '%ct',
  '%cn',
  '%ce',
  '%P',
  '%D',
  '%B',
].join('%x1f')

export const parseDetails = (out: string): Omit<CommitDetails, 'files'> => {
  const [
    hash,
    authored,
    author,
    email,
    committed,
    committer,
    committerEmail,
    parents,
    decoration,
    ...message
  ] = out.split(FS)
  return {
    hash: hash.trim(),
    parents: splitHashes(parents),
    author,
    email,
    time: toMillis(authored),
    committer,
    committerEmail,
    commitTime: toMillis(committed),
    refs: parseDecoration(decoration ?? ''),
    // A message may itself contain the separator: put the pieces back.
    message: message.join(FS).trimEnd(),
  }
}

/** Walks NUL-separated output one token at a time. */
const tokenCursor = (out: string) => {
  const tokens = out.split('\0')
  let at = 0
  return { more: (): boolean => at < tokens.length, take: (): string => tokens[at++] }
}

/** `--name-status -z` output: "M", path, then for a copy or rename "R100", old path, new path. */
export const parseNameStatus = (out: string): ChangedFile[] => {
  const cursor = tokenCursor(out)
  const files: ChangedFile[] = []
  while (cursor.more()) {
    const code = cursor.take()
    if (!code) continue
    const status = code[0]
    if (status === 'R' || status === 'C') {
      const oldPath = cursor.take()
      files.push({ status, path: cursor.take(), oldPath })
    } else {
      files.push({ status, path: cursor.take() })
    }
  }
  return files
}

export type LineCounts = { add: number | null; del: number | null }

// A binary file reports "-" instead of a number.
const countOf = (field: string): number | null => (field === '-' ? null : Number(field))

/**
 * `git diff --numstat -z` output as counts by (new) path. A plain entry is "added<TAB>removed<TAB>path";
 * a rename leaves the path empty and follows with the old path and the new path as separate tokens.
 */
export const parseNumstat = (out: string): Map<string, LineCounts> => {
  const cursor = tokenCursor(out)
  const byPath = new Map<string, LineCounts>()
  while (cursor.more()) {
    const entry = cursor.take()
    if (!entry) continue
    const [added, removed, inlinePath] = entry.split('\t')
    let path = inlinePath
    if (!path) {
      cursor.take()
      path = cursor.take()
    }
    if (path) byPath.set(path, { add: countOf(added), del: countOf(removed) })
  }
  return byPath
}
