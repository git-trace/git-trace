// Git Trace for VS Code. The Orca plugin's worker runs here unchanged, on an `orca` object made of
// VS Code APIs; its panel becomes the Git view and its diff, merge and blame pages editor tabs.
import * as vscode from 'vscode'
import activatePlugin, { deactivate as deactivatePlugin } from '@plugin/worker.ts'
import { registerInlineBlame } from '@/blame/inline-blame.host.ts'
import { locateGit } from '@/host/git-process.ts'
import { createHostCall } from '@/host/host-calls.ts'
import { createOrcaWorkerApi, settingOf } from '@/host/orca-worker.host.ts'
import { createPanelBridge } from '@/host/panel-bridge.ts'
import { createStatusBar } from '@/host/status-bar.host.ts'
import { registerStubDocuments } from '@/host/stub-documents.ts'
import { createBeforeCommit } from '@/host/unsaved-files.ts'
import { createWorkspaceDirectory } from '@/host/workspace-directory.ts'
import { registerPanelView } from '@/webview/panel-view.provider.ts'
import { registerStubEditors } from '@/webview/stub-editor.provider.ts'

/** The status bar item fetches on click, as in Orca (orca-plugin.json statusBarItems). */
const STATUS_BAR_COMMAND = 'gittrace.fetch'

export const activate = async (context: vscode.ExtensionContext): Promise<void> => {
  await locateGit()
  const output = vscode.window.createOutputChannel('Git Trace')
  const bridge = createPanelBridge({
    storageGet: (key) => context.globalState.get(key) ?? null,
    storageSet: (key, value) => context.globalState.update(key, value),
    settingsGet: settingOf,
    beforeCommit: createBeforeCommit((repo, paths) =>
      bridge.request('git.action', { repo, op: 'stage', paths }),
    ),
  })
  const workspaces = createWorkspaceDirectory()
  const statusBar = createStatusBar(STATUS_BAR_COMMAND)
  workspaces.onDidChangeFocus((focus) => bridge.postFrame('workspace.changed', { context: focus }))

  context.subscriptions.push(
    output,
    workspaces,
    statusBar,
    registerPanelView(context, bridge),
    registerStubDocuments(),
    ...registerStubEditors(context, bridge),
  )

  const hostCall = createHostCall(workspaces, statusBar)
  const orca = createOrcaWorkerApi({ context, bridge, hostCall, workspaces, output })
  await activatePlugin(orca)
  context.subscriptions.push(registerInlineBlame(orca, bridge))
}

export const deactivate = (): void => deactivatePlugin()
