// Asks before a commit about files that go into it while the editor has changes of them that are not
// saved: what VS Code's own Git does, under the same setting. Unlike there, saving never stages more
// than the person chose: a file that is staged in part is saved and left at that.
import * as vscode from 'vscode'
import { readlink, realpath } from 'node:fs/promises'
import path from 'node:path'
import { plural } from '@plugin/core/ui/format.utils.ts'
import { mapLimit, runGit } from '@plugin/core/worker/git-runner.ts'
import type { StatusFile } from '@plugin/modules/changes/changes.types.ts'
import { status } from '@plugin/modules/changes/worker/status.read.ts'
import { findRepo } from '@/blame/blame-source.ts'
import type { PlannedCommit } from '@/shared/bridge.types.ts'

const SAVE = 'Save and Commit'
const COMMIT = 'Commit without Saving'
/** A dialog as long as the screen has no buttons in sight. */
const MAX_LISTED = 10

type Unsaved = vscode.TextDocument | vscode.NotebookDocument
type UnsavedFile = {
  path: string
  doc: Unsaved
  /** What the index had of the file when the person was asked. */
  entry: string
  /** Other changes of the file are on disk and not staged. */
  partly: boolean
}

/** Stages files as the panel does. */
type Stage = (repo: string, paths: string[]) => Promise<unknown>

const pathsOf = (files: UnsavedFile[]): string[] => files.map((f) => f.path)
const namesOf = (files: UnsavedFile[]): string => pathsOf(files).join(', ')

/**
 * The file a document is of: the one a symbolic link leads to, which is where saving writes. Any
 * other file keeps its path, as resolving that turns a mapped drive of Windows into another path.
 */
const fileOf = ({ uri: { fsPath } }: Unsaved): Promise<string> =>
  readlink(fsPath)
    .then(() => realpath(fsPath))
    .catch(() => fsPath)

/**
 * The unsaved files of a repository, by the path git has for them. A merge tab's draft is not among
 * them: it is no text document, and its tab is on a git-trace: address.
 */
const unsavedIn = async (repo: string): Promise<Map<string, Unsaved>> => {
  const { textDocuments, notebookDocuments } = vscode.workspace
  const docs = [...textDocuments, ...notebookDocuments].filter(
    (doc) => doc.isDirty && doc.uri.scheme === 'file',
  )
  const files = await Promise.all(docs.map(fileOf))
  const dirs = [...new Set(files.map((file) => path.dirname(file)))]
  // Each folder is asked, as it may be in a repository inside this one or behind a symbolic link.
  const places = await mapLimit(dirs, 4, findRepo)
  return new Map(
    files.flatMap((file, i) => {
      const place = places[dirs.indexOf(path.dirname(file))]
      if (place?.repo !== repo) return []
      return [[place.prefix + path.basename(file), docs[i]] as const]
    }),
  )
}

/** What the index has of each of these files (at least one): mode, hash and stage. */
const entriesOf = async (
  repo: string,
  files: string[],
  list: '--stage' | '--resolve-undo' = '--stage',
): Promise<Map<string, string>> => {
  const out = await runGit(repo, ['ls-files', list, '-z', '--', ...files])
  const rows = out.split('\0').filter(Boolean)
  return new Map(
    rows.map((row) => {
      const tab = row.indexOf('\t')
      return [row.slice(tab + 1), row.slice(0, tab)]
    }),
  )
}

const isStaged = (f: StatusFile): boolean => f.kind === 'changed' && f.index !== '.'

/** The files a commit of the index takes, and whether each has changes on disk that are not staged. */
const stagedIn = async (repo: string, files: string[]): Promise<Map<string, boolean>> => {
  const now = await status(repo)
  const changedOnDisk = new Set(now.files.filter((f) => f.worktree !== '.').map((f) => f.path))
  const staged = now.files.filter(isStaged).map((f) => f.path)
  // A conflict settled as this side had the file: no change to HEAD, and still a part of the merge.
  // Git keeps the record of it after the commit. A merge ends with that one, but a rebase and the
  // like go on, so there it may be of a commit already made.
  const merging = now.inProgress === 'merge'
  const settled = merging ? (await entriesOf(repo, files, '--resolve-undo')).keys() : []
  return new Map([...staged, ...settled].map((file) => [file, changedOnDisk.has(file)]))
}

/** Which of the unsaved files the commit takes, chosen as `git commit` with and without --all does. */
const takenBy = async (
  { repo, all }: PlannedCommit,
  unsaved: Map<string, Unsaved>,
): Promise<UnsavedFile[]> => {
  const files = [...unsaved.keys()]
  // Read first: when the index changes between the two reads, the file is not staged again.
  const entries = await entriesOf(repo, files)
  const staged = all ? null : await stagedIn(repo, files)
  return [...unsaved].flatMap(([file, doc]) => {
    const entry = entries.get(file)
    // --all takes every tracked file, also one without changes on disk: once saved it has some.
    const partly = staged ? staged.get(file) : false
    return entry === undefined || partly === undefined ? [] : [{ path: file, doc, entry, partly }]
  })
}

const detailOf = (files: UnsavedFile[]): string => {
  const rows = files
    .slice(0, MAX_LISTED)
    .map((f) =>
      f.partly
        ? `${f.path} (staged in part, so its unsaved changes stay out of the commit either way)`
        : f.path,
    )
  if (files.length > MAX_LISTED) rows.push(`and ${files.length - MAX_LISTED} more`)
  if (files.some((f) => !f.partly))
    rows.push('', 'Without saving, the commit leaves these changes out.')
  return rows.join('\n')
}

/**
 * Saves the files, and stages those again that were staged whole: what was typed since belongs to them
 * (with --all git takes it anyway). The question may have been open for long, so a file that was
 * unstaged or staged anew meanwhile stays as it is now. A file that cannot be saved holds up none of
 * the others, or the next try would leave out what was typed in them.
 */
const saveAndStage = async (
  { repo, all }: PlannedCommit,
  files: UnsavedFile[],
  stage: Stage,
): Promise<void> => {
  const saved = await Promise.all(
    files.map(({ doc }) =>
      doc.save().then(
        (ok) => ok,
        () => false,
      ),
    ),
  )
  const problems: string[] = []
  const failed = files.filter((_, i) => !saved[i])
  if (failed.length > 0)
    problems.push(
      `Could not save ${namesOf(failed)}. Save it, check what is staged, then commit again.`,
    )
  let whole = files.filter((f, i) => saved[i] && !all && !f.partly)
  try {
    if (whole.length > 0) {
      const now = await entriesOf(repo, pathsOf(whole))
      whole = whole.filter((f) => now.get(f.path) === f.entry)
    }
    if (whole.length > 0) await stage(repo, pathsOf(whole))
  } catch (err) {
    problems.push(
      `Saved, but not staged: ${namesOf(whole)}. Stage what you typed, then commit again.`,
      String((err as Error)?.message ?? err),
    )
  }
  if (problems.length > 0) throw new Error(problems.join('\n'))
}

/** Whether git would have nothing to commit. A merge may have no changes to HEAD and is committed. */
const nothingStaged = async (repo: string): Promise<boolean> => {
  const { files, inProgress } = await status(repo)
  return !inProgress && !files.some(isStaged)
}

/** Resolves whether the commit may go ahead; rejects, with what to tell the person, when it cannot. */
export const createBeforeCommit =
  (stage: Stage) =>
  async (commit: PlannedCommit): Promise<boolean> => {
    const { repo, all } = commit
    const setting = vscode.workspace
      .getConfiguration('git', vscode.Uri.file(repo))
      .get<unknown>('promptToSaveFilesBeforeCommit')
    // It was true or false once, and VS Code's Git still takes false for never.
    if (setting === 'never' || setting === false || (setting === 'staged' && all)) return true
    const unsaved = await unsavedIn(repo)
    const files = unsaved.size > 0 ? await takenBy(commit, unsaved) : []
    if (files.length === 0) return true

    const answer = await vscode.window.showWarningMessage(
      `Unsaved changes in ${plural(files.length, 'file')} of this commit`,
      { modal: true, detail: detailOf(files) },
      SAVE,
      COMMIT,
    )
    if (answer === undefined) return false
    if (answer === SAVE) await saveAndStage(commit, files, stage)
    if (!all && (await nothingStaged(repo)))
      throw new Error('Nothing is staged any more, so there is nothing to commit.')
    return true
  }
