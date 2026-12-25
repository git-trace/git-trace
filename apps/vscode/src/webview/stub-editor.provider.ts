// Diff, merge and blame tabs: VS Code opens the stub files the plugin writes (.gitdiff, .gittrace,
// .gitblame) with the matching page, and the page reads its stub as Orca's `orca.document`.
import * as vscode from 'vscode'
import { STUB_EDITORS } from '@/constants/extension.constants.ts'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import { registerMergeEditor } from './merge-editor.provider.ts'
import { showPage } from './webview-page.ts'

export const registerStubEditors = (
  context: vscode.ExtensionContext,
  bridge: PanelBridge,
): vscode.Disposable[] =>
  STUB_EDITORS.map(({ viewType, page }) =>
    page === 'merge'
      ? registerMergeEditor(context, bridge, viewType)
      : vscode.window.registerCustomEditorProvider(
          viewType,
          {
            resolveCustomTextEditor: async (document, panel) => {
              const link = bridge.attach(panel.webview, 'editor', page, {
                text: () => document.getText(),
              })
              panel.onDidDispose(() => link.dispose())
              await showPage(context, panel.webview, page, 'editor')
            },
          },
          // Keep the page, its scroll and its selection when its tab is in the background.
          { webviewOptions: { retainContextWhenHidden: true } },
        ),
  )
