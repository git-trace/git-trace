// The Git view in Git Trace's activity bar container: the plugin's panel page, kept alive while
// hidden as Orca keeps its panel (`whenHidden: keep`).
import * as vscode from 'vscode'
import { PANEL_VIEW_ID } from '@/constants/extension.constants.ts'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import { showPage } from './webview-page.ts'

export const registerPanelView = (
  context: vscode.ExtensionContext,
  bridge: PanelBridge,
): vscode.Disposable =>
  vscode.window.registerWebviewViewProvider(
    PANEL_VIEW_ID,
    {
      resolveWebviewView: async (view) => {
        // Listen before the page loads, so its first requests are answered.
        const link = bridge.attach(view.webview, 'panel', 'git')
        view.onDidDispose(() => link.dispose())
        await showPage(context, view.webview, 'panel', 'panel')
      },
    },
    { webviewOptions: { retainContextWhenHidden: true } },
  )
