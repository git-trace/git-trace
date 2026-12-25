// VS Code's side of Orca's workspaces: the rows of `workspace.list` for this window's folders, the
// focused one (where the active editor's file is), and a signal when that focus moves.
import * as vscode from 'vscode'
import path from 'node:path'
import { runGit } from '@plugin/core/worker/git-runner.ts'
import { parseWorktreeList } from '@plugin/modules/worktrees/worker/worktrees.parse.ts'
import { stubFileOfUri } from './stub-documents.ts'
import {
  rowOfFile,
  workspaceRows,
  type FolderScan,
  type WorkspaceRow,
} from './workspace-rows.utils.ts'

/** Worktrees appear and go from a terminal too, so a listing is reused only briefly. */
const LIST_TTL_MS = 5_000

export type FocusContext = {
  workspaceId: string
  branch: string
  displayName: string
  terminals: { id: string; title?: string }[]
} | null

const scanFolder = async (folder: string): Promise<FolderScan> => {
  const [list, top] = await Promise.all([
    runGit(folder, ['worktree', 'list', '--porcelain']).catch(() => null),
    runGit(folder, ['rev-parse', '--show-toplevel']).catch(() => null),
  ])
  const worktrees =
    list === null
      ? null
      : parseWorktreeList(list).map((w) => ({ ...w, path: path.normalize(w.path) }))
  return { folder, worktrees, toplevel: top ? path.normalize(top.trim()) : null }
}

const activeFile = (): string | null => {
  const editor = vscode.window.activeTextEditor
  if (editor?.document.uri.scheme === 'file') return editor.document.uri.fsPath
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as
    { uri?: vscode.Uri } | undefined
  if (!input?.uri) return null
  // A Git Trace tab belongs to the repository its stub file sits in.
  return input.uri.scheme === 'file' ? input.uri.fsPath : stubFileOfUri(input.uri)
}

export const createWorkspaceDirectory = () => {
  let listing: { at: number; rows: Promise<WorkspaceRow[]> } | null = null
  let focusedId: string | null = null
  /** Where the last active file was: what stays in focus while no file is (Settings, a terminal). */
  let lastFileRowId: string | null = null
  const focusMoved = new vscode.EventEmitter<FocusContext>()

  const list = (): Promise<WorkspaceRow[]> => {
    if (!listing || Date.now() - listing.at > LIST_TTL_MS) {
      const folders = (vscode.workspace.workspaceFolders ?? []).filter(
        (f) => f.uri.scheme === 'file',
      )
      listing = {
        at: Date.now(),
        rows: Promise.all(folders.map((f) => scanFolder(f.uri.fsPath))).then(workspaceRows),
      }
    }
    return listing.rows
  }

  const focusedRow = async (): Promise<WorkspaceRow | null> => {
    const rows = await list()
    const file = activeFile()
    const byFile = file ? rowOfFile(rows, file) : null
    if (byFile) lastFileRowId = byFile.id
    const kept = byFile ?? rows.find((r) => r.id === lastFileRowId)
    if (kept) return kept
    const first = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    return first ? rowOfFile(rows, first) : null
  }

  const readContext = async (): Promise<FocusContext> => {
    const row = await focusedRow()
    return row
      ? { workspaceId: row.id, branch: row.branch ?? '', displayName: row.name, terminals: [] }
      : null
  }

  const announce = async (): Promise<void> => {
    const context = await readContext()
    const id = context?.workspaceId ?? null
    if (id === focusedId) return
    focusedId = id
    focusMoved.fire(context)
  }

  const subscriptions = [
    focusMoved,
    vscode.window.onDidChangeActiveTextEditor(() => void announce()),
    vscode.window.tabGroups.onDidChangeTabs(() => void announce()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      listing = null
      void announce()
    }),
  ]

  /** The row a workspace id names, as `workspace.list` gave it. */
  const find = async (id: string): Promise<WorkspaceRow | undefined> =>
    (await list()).find((r) => r.id === id)

  return {
    list,
    find,
    readContext,
    onDidChangeFocus: focusMoved.event,
    dispose: () => subscriptions.forEach((s) => s.dispose()),
  }
}

export type WorkspaceDirectory = ReturnType<typeof createWorkspaceDirectory>
