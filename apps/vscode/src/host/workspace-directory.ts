// VS Code's side of Orca's workspaces: the rows of `workspace.list` for this window's folders, the
// focused one (where the active editor's file is), and a signal when that focus moves.
import * as vscode from 'vscode'
import { scanFolder } from './folder-scan.ts'
import { stubFileOfUri } from './stub-documents.ts'
import {
  resolveInFolders,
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

type Listing = { scans: FolderScan[]; rows: WorkspaceRow[] }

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
  let listing: { at: number; read: Promise<Listing> } | null = null
  let focusedId: string | null = null
  /** Where the last active file was: what stays in focus while no file is (Settings, a terminal). */
  let lastFileRowId: string | null = null
  const focusMoved = new vscode.EventEmitter<FocusContext>()

  const scan = async (folders: string[]): Promise<Listing> => {
    const scans = await Promise.all(folders.map(scanFolder))
    return { scans, rows: workspaceRows(scans) }
  }

  const read = (): Promise<Listing> => {
    if (!listing || Date.now() - listing.at > LIST_TTL_MS) {
      const folders = (vscode.workspace.workspaceFolders ?? []).filter(
        (f) => f.uri.scheme === 'file',
      )
      listing = { at: Date.now(), read: scan(folders.map((f) => f.uri.fsPath)) }
    }
    return listing.read
  }

  const list = async (): Promise<WorkspaceRow[]> => (await read()).rows

  const focusedRow = async (): Promise<WorkspaceRow | null> => {
    const { scans, rows } = await read()
    const rowOf = (file: string) => rowOfFile(rows, resolveInFolders(scans, file))
    const file = activeFile()
    const byFile = file ? rowOf(file) : null
    if (byFile) lastFileRowId = byFile.id
    const kept = byFile ?? rows.find((r) => r.id === lastFileRowId)
    if (kept) return kept
    const first = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    return first ? rowOf(first) : null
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
    // Going to another group changes no tab, and between two Git Trace tabs no text editor either.
    vscode.window.tabGroups.onDidChangeTabGroups(() => void announce()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      listing = null
      void announce()
    }),
  ]

  /** The row a workspace id names, as `workspace.list` gave it. */
  const find = async (id: string): Promise<WorkspaceRow | undefined> =>
    (await list()).find((r) => r.id === id)

  /** Whether a folder of this window is in the row's worktree itself, not in one nested inside it. */
  const isOpenHere = async (row: WorkspaceRow): Promise<boolean> => {
    const { scans, rows } = await read()
    return scans.some((s) => rowOfFile(rows, s.resolved ?? s.folder)?.id === row.id)
  }

  return {
    list,
    find,
    isOpenHere,
    readContext,
    onDidChangeFocus: focusMoved.event,
    dispose: () => subscriptions.forEach((s) => s.dispose()),
  }
}

export type WorkspaceDirectory = ReturnType<typeof createWorkspaceDirectory>
