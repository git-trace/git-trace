// Orca's host methods the plugin's worker calls, answered by VS Code: its workspaces, the status
// bar item, notifications, and opening the plugin's diff, merge and blame tabs.
import * as vscode from 'vscode'
import path from 'node:path'
import { STUB_EDITORS } from '@/constants/extension.constants.ts'
import { stubUri } from './stub-documents.ts'
import type { StatusBar } from './status-bar.host.ts'
import type { BarFields } from './status-bar.utils.ts'
import type { WorkspaceDirectory } from './workspace-directory.ts'

type Params = Record<string, unknown> | undefined

const notSupported = (method: string): Error =>
  Object.assign(new Error(`${method} is not available in VS Code`), { code: 'not_supported' })

const requireRow = async (workspaces: WorkspaceDirectory, id: unknown) => {
  const row = typeof id === 'string' ? await workspaces.find(id) : undefined
  if (!row) throw Object.assign(new Error('Unknown workspace'), { code: 'not_found' })
  return row
}

/** A worktree outside this window opens in a new one; one already here needs nothing. */
const openWorkspace = async (workspaces: WorkspaceDirectory, params: Params) => {
  const row = await requireRow(workspaces, params?.workspaceId)
  const here = (vscode.workspace.workspaceFolders ?? []).some(
    (f) => f.uri.fsPath === row.path || f.uri.fsPath.startsWith(row.path + path.sep),
  )
  if (!here)
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(row.path), {
      forceNewWindow: true,
    })
  return { opened: true }
}

/** Opens a stub the plugin wrote (relative to its workspace) in the matching Git Trace tab. The tab
 * is on the stub's git-trace: URI, so the Explorer leaves the stub's folder alone. */
const openEditor = async (workspaces: WorkspaceDirectory, params: Params) => {
  const row = await requireRow(workspaces, params?.workspaceId)
  const relative = String(params?.path ?? '')
  const editor = STUB_EDITORS.find((e) => relative.endsWith(e.ext))
  if (!editor) throw Object.assign(new Error('Not a Git Trace tab'), { code: 'invalid_params' })
  const uri = stubUri(path.join(row.path, relative))
  await vscode.commands.executeCommand('vscode.openWith', uri, editor.viewType)
  return { opened: true }
}

export const createHostCall =
  (workspaces: WorkspaceDirectory, statusBar: StatusBar) =>
  async (method: string, params?: Params): Promise<unknown> => {
    switch (method) {
      case 'workspace.list':
        return { workspaces: await workspaces.list(), truncated: false }
      case 'workspace.readContext':
        return workspaces.readContext()
      case 'workspace.open':
        return openWorkspace(workspaces, params)
      case 'editor.open':
        return openEditor(workspaces, params)
      case 'statusBar.update':
        statusBar.update((params ?? {}) as BarFields)
        return { ok: true }
      case 'notifications.show': {
        const { title, body } = (params ?? {}) as { title?: string; body?: string }
        void vscode.window.showInformationMessage(body ? `${title}: ${body}` : String(title ?? ''))
        return { delivered: true }
      }
      default:
        throw notSupported(method)
    }
  }

export type HostCall = ReturnType<typeof createHostCall>
