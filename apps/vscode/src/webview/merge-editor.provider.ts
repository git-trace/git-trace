// The merge tab: a custom editor VS Code marks as unsaved while it holds merged work, so that closing
// the tab or the window asks first. Only the page's own Apply writes the Result: it checks for open
// conflicts and that the file is still the one that was read, which a plain Save cannot.
import * as vscode from 'vscode'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import type { FrameMessage } from '@/shared/bridge.types.ts'
import { showPage } from './webview-page.ts'

type MergeDocument = vscode.CustomDocument & { text: string; unsaved: boolean }

const USE_APPLY = 'Use Apply in the merge tab to save the Result.'

export const registerMergeEditor = (
  context: vscode.ExtensionContext,
  bridge: PanelBridge,
  viewType: string,
): vscode.Disposable => {
  const changed = new vscode.EventEmitter<vscode.CustomDocumentContentChangeEvent<MergeDocument>>()

  /** Saving succeeds only once there is nothing left to lose; VS Code shows the error. */
  const refuseUnsaved = async (document: MergeDocument): Promise<void> => {
    if (document.unsaved) throw new Error(USE_APPLY)
  }

  const provider: vscode.CustomEditorProvider<MergeDocument> = {
    onDidChangeCustomDocument: changed.event,
    openCustomDocument: async (uri) => ({
      uri,
      text: (await vscode.workspace.openTextDocument(uri)).getText(),
      unsaved: false,
      dispose: () => undefined,
    }),
    resolveCustomEditor: async (document, panel) => {
      const link = bridge.attach(panel.webview, 'editor', 'merge', () => document.text)
      const listening = panel.webview.onDidReceiveMessage((message: FrameMessage) => {
        if (message?.t !== 'unsaved' || message.unsaved === document.unsaved) return
        document.unsaved = message.unsaved
        if (document.unsaved) changed.fire({ document })
        // A custom editor turns clean only by a save, which has nothing to write by now.
        else void vscode.workspace.save(document.uri)
      })
      panel.onDidDispose(() => {
        listening.dispose()
        link.dispose()
      })
      await showPage(context, panel.webview, 'merge', 'editor')
    },
    saveCustomDocument: refuseUnsaved,
    saveCustomDocumentAs: refuseUnsaved,
    revertCustomDocument: async () => undefined,
    // The work lives in the page and cannot be brought back after a restart: VS Code then asks
    // before it closes the window.
    backupCustomDocument: () => Promise.reject(new Error(USE_APPLY)),
  }

  return vscode.Disposable.from(
    changed,
    vscode.window.registerCustomEditorProvider(viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  )
}
