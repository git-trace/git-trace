// Asks before a commit about files that go into it while the editor has changes of them that are not
// saved: what VS Code's own Git does, under the same setting. Unlike there, saving never stages more
// than the person chose: a file that is staged in part is saved and left at that.
import * as vscode from 'vscode'
import path from 'node:path'
import { plural } from '@plugin/core/ui/format.utils.ts'
import { mapLimit, runGit } from '@plugin/core/worker/git-runner.ts'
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
  /** Other changes of the file are on disk and not staged. */
  partly: boolean
}

/**
 * The unsaved files of a repository, by the path git has for them. A merge tab's draft is not among
 * them: it is no text document, and its tab is on a git-trace: address.
 */
const unsavedIn = async (repo: string): Promise<Map<string, Unsaved>> => {
  const { textDocuments, notebookDocuments } = vscode.workspace
  const docs = [...textDocuments, ...notebookDocuments].filter(
    (doc) => doc.isDirty && doc.uri.scheme === 'file',
  )
  const dirOf = (doc: Unsaved): string => path.dirname(doc.uri.fsPath)
  const dirs = [...new Set(docs.map(dirOf))]
  // Each folder is asked, as it may be in a repository inside this one or behind a symbolic link.
  const places = await mapLimit(dirs, 4, findRepo)
  return new Map(
    docs.flatMap((doc) => {
      const place = places[dirs.indexOf(dirOf(doc))]
      if (place?.repo !== repo) return []
      return [[place.prefix + path.basename(doc.uri.fsPath), doc] as const]
    }),
  )
}

/** Which of the unsaved files the commit takes, chosen as `git commit` with and without --all does. */
const takenBy = async (
  { repo, all }: PlannedCommit,
  unsaved: Map<string, Unsaved>,
): Promise<UnsavedFile[]> => {
  const partly = new Map<string, boolean>()
  if (all) {
    // Also a file without changes on disk: once saved it has some, and --all takes them.
    const tracked = await runGit(repo, ['ls-files', '-z', '--', ...unsaved.keys()])
    for (const file of tracked.split('\0')) partly.set(file, false)
  } else {
    for (const { path: file, kind, index, worktree } of (await status(repo)).files)
      if (kind === 'changed' && index !== '.' && index !== 'D') partly.set(file, worktree !== '.')
  }
  return [...unsaved].flatMap(([file, doc]) => {
    const inPart = partly.get(file)
    return inPart === undefined ? [] : [{ path: file, doc, partly: inPart }]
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

const saveAll = async (files: UnsavedFile[]): Promise<void> => {
  const saved = await Promise.all(
    files.map(({ doc }) =>
      doc.save().then(
        (ok) => ok,
        () => false,
      ),
    ),
  )
  const failed = files.filter((_, i) => !saved[i]).map((f) => f.path)
  if (failed.length > 0)
    throw new Error(
      `Could not save ${failed.join(', ')}. Save it, check what is staged, then commit again.`,
    )
}

/**
 * Resolves whether the commit may go ahead; rejects when a file could not be saved. `stage` stages
 * files as the panel does.
 */
export const createBeforeCommit =
  (stage: (repo: string, paths: string[]) => Promise<unknown>) =>
  async (commit: PlannedCommit): Promise<boolean> => {
    const { repo, all } = commit
    const setting = vscode.workspace
      .getConfiguration('git', vscode.Uri.file(repo))
      .get<string>('promptToSaveFilesBeforeCommit')
    if (setting === 'never' || (setting === 'staged' && all)) return true
    const unsaved = await unsavedIn(repo)
    const files = unsaved.size > 0 ? await takenBy(commit, unsaved) : []
    if (files.length === 0) return true

    const answer = await vscode.window.showWarningMessage(
      `Unsaved changes in ${plural(files.length, 'file')} of this commit`,
      { modal: true, detail: detailOf(files) },
      SAVE,
      COMMIT,
    )
    if (answer !== SAVE) return answer === COMMIT
    await saveAll(files)
    // The whole file was staged, so what was typed since belongs to it. With --all git takes it anyway.
    const whole = files.filter((f) => !all && !f.partly).map((f) => f.path)
    if (whole.length > 0) await stage(repo, whole)
    return true
  }
