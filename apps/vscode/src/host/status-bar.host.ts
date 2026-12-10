// The plugin's one status bar item ("branch"), as a VS Code status bar item. Each update replaces
// only the fields it names, as Orca's statusBar.update does.
import * as vscode from 'vscode'
import { barBackground, barText, INITIAL_BAR, type BarFields } from './status-bar.utils.ts'

export const createStatusBar = (command: string) => {
  const item = vscode.window.createStatusBarItem(
    'gitTrace.branch',
    vscode.StatusBarAlignment.Left,
    50,
  )
  item.name = 'Git Trace'
  item.command = command
  let fields: BarFields = { ...INITIAL_BAR }

  const render = (): void => {
    item.text = barText(fields)
    item.tooltip = fields.tooltip
    const background = barBackground(fields.tone)
    item.backgroundColor = background ? new vscode.ThemeColor(background) : undefined
    if (fields.visible === false) item.hide()
    else item.show()
  }

  const update = (next: BarFields): void => {
    fields = { ...fields, ...next }
    render()
  }

  render()
  return { update, dispose: () => item.dispose() }
}

export type StatusBar = ReturnType<typeof createStatusBar>
