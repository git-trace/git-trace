// Loads one of the plugin's pages into a webview: scripts on, only dist/webview readable, and the
// page rewritten for VS Code by html-template.utils.ts.
import * as vscode from 'vscode'
import { randomBytes } from 'node:crypto'
import type { PageName } from '@/constants/extension.constants.ts'
import { HOST_NAME } from '@/host/host-name.ts'
import { toWebviewHtml } from './html-template.utils.ts'

const pagesFolder = (context: vscode.ExtensionContext): vscode.Uri =>
  vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview')

export const showPage = async (
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
  page: PageName,
  surface: 'panel' | 'editor',
): Promise<void> => {
  const folder = pagesFolder(context)
  webview.options = { enableScripts: true, localResourceRoots: [folder] }
  const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, `${page}.html`))
  webview.html = toWebviewHtml(new TextDecoder().decode(bytes), {
    base: webview.asWebviewUri(folder).toString(),
    cspSource: webview.cspSource,
    nonce: randomBytes(16).toString('hex'),
    surface,
    hostName: HOST_NAME,
  })
}
