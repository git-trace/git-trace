// Conflicts for the merge editor: which files are in conflict, the three versions of one file, and the
// writes that settle it. Everything goes through git, so repositories git reaches inside WSL work too.
import type {
  ConflictHead,
  ConflictInfo,
  VersionHead,
  WholeReason,
} from '#src/modules/conflicts/conflicts.types.ts'
import type { Side } from '#src/core/shared/git.types.ts'
import { splitText } from '../../../core/shared/text-parts.ts'
import { assertPaths } from '../../../core/worker/git-guards.ts'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { GitError, runGitBuffer } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'
import { DEFAULT_LABELS, sideLabels } from './conflict-labels.ts'
import { gitText } from './git-text.ts'
import { operationInProgress } from './operation-state.ts'

export { operationInProgress }

/** A stage bigger than this is only offered as a whole-file Yours/Theirs choice. */
export const MAX_MERGE_BYTES = 1 << 20

/** One answer to the panel holds at most 1 MiB, and a conflict sends the first part of four versions. */
const PART_BYTES = 192 * 1024

/** Two-letter status codes of an unmerged path and how the panel words them. */
const CODE_WORDS = new Map<string, string>([
  ['UU', 'both modified'],
  ['AA', 'both added'],
  ['AU', 'added by you'],
  ['UA', 'added by them'],
  ['DU', 'deleted by you'],
  ['UD', 'deleted by them'],
  ['DD', 'both deleted'],
])

export const conflictType = (code: string): string => CODE_WORDS.get(code) ?? 'conflict'

const LIST_UNMERGED = ['status', '--porcelain=v2', '-z', '--untracked-files=no']

export const conflictInfo = async (repo: string): Promise<ConflictInfo> => {
  const [listing, op] = await Promise.all([gitText(repo, LIST_UNMERGED), operationInProgress(repo)])
  const files = parseStatus(listing)
    .files.filter((entry) => entry.kind === 'conflict')
    .map((entry) => {
      const code = entry.index + entry.worktree
      return { path: entry.path, code, type: conflictType(code) }
    })
  const labels = op || files.length > 0 ? await sideLabels(repo, op) : DEFAULT_LABELS
  return { op, files, oursLabel: labels[0], theirsLabel: labels[1] }
}

/** How many files are in conflict; 0 when that cannot be read. */
export const countConflicts = (repo: string): Promise<number> =>
  conflictInfo(repo).then(
    (info) => info.files.length,
    () => 0,
  )

type Stage = { mode: string; sha: string }
type IndexStages = { base?: Stage; ours?: Stage; theirs?: Stage }

const STAGE_SLOTS = { 1: 'base', 2: 'ours', 3: 'theirs' } as const

/** The index entries of an unmerged path, from `ls-files -u` (mode, hash, stage, tab, name). */
const readStages = async (repo: string, path: string): Promise<IndexStages> => {
  const found: IndexStages = {}
  const listing = await gitText(repo, ['ls-files', '-u', '-z', '--', path])
  for (const record of listing.split('\0')) {
    const tab = record.indexOf('\t')
    if (tab < 0) continue
    const [mode, sha, stage] = record.slice(0, tab).split(' ')
    const slot = STAGE_SLOTS[Number(stage) as 1 | 2 | 3]
    if (slot && mode && sha) found[slot] = { mode, sha }
  }
  return found
}

const hasAnyStage = (st: IndexStages): boolean => Boolean(st.base || st.ours || st.theirs)

/** Text means valid UTF-8 with no NUL byte among the first 8000; everything else counts as binary. */
const looksLikeText = (buf: Buffer): boolean => {
  const nul = buf.indexOf(0)
  if (nul >= 0 && nul < 8000) return false
  const roundTrip = Buffer.from(buf.toString('utf8'))
  return roundTrip.equals(buf)
}

const loadStage = (repo: string, stage: Stage | undefined): Promise<Buffer | null> =>
  stage
    ? runGitBuffer(repo, ['cat-file', 'blob', stage.sha], { maxBytes: MAX_MERGE_BYTES + 1 })
    : Promise.resolve(null)

type Blobs = { base: Buffer | null; ours: Buffer | null; theirs: Buffer | null }

const wholeFileReason = ({ base, ours, theirs }: Blobs): WholeReason => {
  if (!ours || !theirs) return 'structural'
  const given = [base, ours, theirs].filter((b): b is Buffer => b !== null)
  if (given.some((b) => b.length > MAX_MERGE_BYTES)) return 'large'
  return given.every(looksLikeText) ? false : 'binary'
}

const partsOf = (blob: Buffer): string[] => splitText(blob.toString('utf8'), PART_BYTES)

const headOf = (sha: string, blob: Buffer): VersionHead => {
  const parts = partsOf(blob)
  return { sha, text: parts[0], parts: parts.length }
}

/** A later part of a version, by its blob: the content behind a hash cannot change between parts. */
export const readVersionPart = async (
  repo: string,
  sha: unknown,
  part: number,
): Promise<{ text: string }> => {
  if (typeof sha !== 'string' || !/^[0-9a-f]{40,64}$/.test(sha)) throw new GitError('Invalid blob')
  const blob = await loadStage(repo, { mode: '', sha })
  const text = blob ? partsOf(blob)[part] : undefined
  if (text === undefined) throw new GitError('That part of the file does not exist')
  return { text }
}

/** The blob the index would store the working file as (clean filters applied); '' without a file. */
const workingSha = (repo: string, path: string, options: string[] = []): Promise<string> =>
  gitText(repo, ['hash-object', ...options, '--', path]).catch(() => '')

/**
 * Tells one conflict from another. A rebase that stops at its next commit, or an edit of the file
 * somewhere else, gives the same path another stamp.
 */
const stampOf = (st: IndexStages, working: string): string =>
  [st.base, st.ours, st.theirs]
    .map((stage) => (stage ? `${stage.mode} ${stage.sha}` : ''))
    .concat(working)
    .join(',')

export const conflictStamp = async (
  repo: string,
  path: string,
): Promise<{ stamp: string | null }> => {
  assertPaths([path])
  const st = await readStages(repo, path)
  return { stamp: hasAnyStage(st) ? stampOf(st, await workingSha(repo, path)) : null }
}

/** Refuses a write that was decided on another conflict than the file has now. */
const assertSameConflict = async (repo: string, path: string, stamp: unknown): Promise<void> => {
  const now = await conflictStamp(repo, path)
  if (now.stamp === null) throw new GitError(`${path} is no longer in conflict`)
  if (now.stamp !== stamp)
    throw new GitError(`${path} changed after this tab read it, so nothing was written`)
}

/**
 * The working file by its blob, so edits made after the conflict appeared can be told from the
 * untouched markers. Null when it cannot be read as text.
 */
const workingCopy = async (repo: string, sha: string): Promise<VersionHead | null> => {
  try {
    const blob = await runGitBuffer(repo, ['cat-file', 'blob', sha], {
      maxBytes: MAX_MERGE_BYTES + 1,
    })
    return looksLikeText(blob) ? headOf(sha, blob) : null
  } catch {
    return null
  }
}

const deletedBy = (st: IndexStages): ConflictHead['deleted'] => {
  if (!st.ours && !st.theirs) return 'both'
  if (!st.ours) return 'ours'
  if (!st.theirs) return 'theirs'
  return null
}

/** The three versions of a conflicted file as git stores them; `whole` says why only a whole side fits. */
export const readConflict = async (repo: string, path: string): Promise<ConflictHead> => {
  assertPaths([path])
  const st = await readStages(repo, path)
  if (!hasAnyStage(st)) throw new GitError(`${path} is not in conflict`)
  const blobs: Blobs = {
    base: await loadStage(repo, st.base),
    ours: await loadStage(repo, st.ours),
    theirs: await loadStage(repo, st.theirs),
  }
  const whole = wholeFileReason(blobs)
  const head = (slot: keyof Blobs): VersionHead | null =>
    whole ? null : headOf(st[slot]?.sha ?? '', blobs[slot] ?? Buffer.from(''))
  const modeSource = st.ours ?? st.theirs ?? st.base
  // Stored only when its text is wanted: the blob of a large binary file has no other use here.
  const working = await workingSha(repo, path, whole ? [] : ['-w'])
  return {
    path,
    base: head('base'),
    ours: head('ours'),
    theirs: head('theirs'),
    current: whole || !working ? null : await workingCopy(repo, working),
    whole,
    deleted: deletedBy(st),
    mode: modeSource?.mode ?? '100644',
    stamp: stampOf(st, working),
  }
}

const requireText = (content: unknown): string => {
  if (typeof content === 'string') return content
  throw new GitError('Missing content')
}

/**
 * Stores the merged text as the resolution: the blob is written without filters (it is already in
 * index form), staged at stage 0, then checked out so git's own line-ending rules write the file.
 * `stamp` names the conflict the text was merged from: only that one is overwritten.
 */
export const writeResolved = async (
  repo: string,
  path: string,
  content: unknown,
  stamp: string,
): Promise<string> => {
  assertPaths([path])
  const text = requireText(content)
  const st = await readStages(repo, path)
  const mode = (st.ours ?? st.theirs)?.mode ?? '100644'
  const stored = await writeGit(repo, ['hash-object', '-w', '--stdin', '--no-filters'], {
    input: text,
  })
  // Last thing before the write, so that hardly any time is left for the conflict to change.
  await assertSameConflict(repo, path, stamp)
  const entry = `${mode},${stored.trim()},${path}`
  await writeGit(repo, ['update-index', '--add', '--cacheinfo', entry])
  await writeGit(repo, ['checkout-index', '-f', '--', path])
  return ''
}

const requireSide = (side: unknown): Side => {
  if (side === 'ours' || side === 'theirs') return side
  throw new GitError('Invalid side')
}

/**
 * Settles whole files with one side; a side that deleted the file makes the file go away. With a
 * `stamp` (one file, from its merge tab) only the conflict that tab showed is settled.
 */
export const resolveSide = async (
  repo: string,
  paths: unknown,
  side: Side,
  stamp?: string,
): Promise<string> => {
  const chosen = requireSide(side)
  const targets = assertPaths(paths)
  if (stamp !== undefined) await assertSameConflict(repo, targets[0], stamp)
  for (const path of targets) {
    const st = await readStages(repo, path)
    if (st[chosen]) {
      await writeGit(repo, ['checkout', `--${chosen}`, '--', path])
      await writeGit(repo, ['add', '--', path])
    } else {
      await writeGit(repo, ['rm', '-q', '-f', '--ignore-unmatch', '--', path])
    }
  }
  return ''
}
