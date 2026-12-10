// Stands in for the plugin's core/worker/reveal-panel.ts in the VS Code build (see build.mjs):
// palette commands bring the Git view into sight instead of starting Orca's CLI.
import * as vscode from 'vscode'
import { PANEL_VIEW_ID } from '@/constants/extension.constants.ts'

export const revealPanel = async (_panel: string): Promise<boolean> => {
  try {
    await vscode.commands.executeCommand(`${PANEL_VIEW_ID}.focus`)
    return true
  } catch {
    return false
  }
}
