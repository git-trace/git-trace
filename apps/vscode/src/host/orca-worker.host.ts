// The `orca` object the plugin's worker receives, made of VS Code APIs: requests and posts go through
// the panel bridge, commands to VS Code's command registry, settings to the `gitTrace.*`
// configuration, storage to the extension's global state, and host calls to host-calls.ts.
import * as vscode from 'vscode'
import type { OrcaWorkerApi } from 'orca/worker'
import { NOTIFY_COMMANDS, SETTINGS_SECTION } from '@/constants/extension.constants.ts'
import type { HostCall } from './host-calls.ts'
import type { PanelBridge } from './panel-bridge.ts'
import type { FocusContext, WorkspaceDirectory } from './workspace-directory.ts'

type Deps = {
  context: vscode.ExtensionContext
  bridge: PanelBridge
  hostCall: HostCall
  workspaces: WorkspaceDirectory
  output: vscode.OutputChannel
}

type CommandHandler = (args: unknown, context: { signal: AbortSignal }) => unknown

const NO_OP = { dispose: () => undefined }

const messageOf = (err: unknown): string => String((err as Error)?.message ?? err)

/** Orca shows a command's string result; here sync outcomes are messages, the rest status text. */
const runCommand = async (id: string, handler: CommandHandler, args: unknown): Promise<void> => {
  try {
    const result = await handler(args, { signal: new AbortController().signal })
    if (typeof result !== 'string' || result === '') return
    if (NOTIFY_COMMANDS.has(id)) void vscode.window.showInformationMessage(`Git Trace: ${result}`)
    else vscode.window.setStatusBarMessage(`$(git-branch) ${result}`, 5000)
  } catch (err) {
    void vscode.window.showErrorMessage(`Git Trace: ${messageOf(err)}`)
  }
}

export const settingOf = (key: string): unknown =>
  vscode.workspace.getConfiguration(SETTINGS_SECTION).get(key) ?? null

export const createOrcaWorkerApi = ({ context, bridge, hostCall, workspaces, output }: Deps) => {
  const keep = <T extends vscode.Disposable>(d: T): T => {
    context.subscriptions.push(d)
    return d
  }

  const api = {
    api: { major: 1, minor: 8 },
    grantedCapabilities: [],
    commands: {
      register: (id: string, handler: CommandHandler) =>
        keep(vscode.commands.registerCommand(id, (args) => runCommand(id, handler, args))),
    },
    events: {
      on: (event: string, handler: (payload: { context: FocusContext }) => unknown) =>
        event === 'workspace.changed'
          ? keep(workspaces.onDidChangeFocus((focus) => void handler({ context: focus })))
          : NO_OP,
    },
    hooks: { on: () => NO_OP },
    host: { call: hostCall, has: () => true },
    panels: {
      handle: bridge.handle,
      post: (event: string, payload?: unknown, options?: { panel?: string }) =>
        bridge.post(event, payload, options?.panel),
    },
    settings: {
      get: async (key: string) => settingOf(key),
      onDidChange: (handler: () => unknown) =>
        keep(
          vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(SETTINGS_SECTION)) void handler()
          }),
        ),
    },
    storage: {
      get: async (key: string) => context.globalState.get(key) ?? null,
      set: async (key: string, value: unknown) => {
        await context.globalState.update(key, value)
        return null
      },
      delete: async (key: string) => {
        await context.globalState.update(key, undefined)
        return null
      },
    },
    secrets: {
      get: (key: string) => context.secrets.get(key).then((v) => v ?? null),
      set: (key: string, value: string) => context.secrets.store(key, value),
      delete: (key: string) => context.secrets.delete(key),
    },
    log: (message: string) => output.appendLine(message),
  }
  // Only the members the plugin uses exist; the cast is where VS Code stands in for Orca.
  return api as unknown as OrcaWorkerApi
}
