// Connects the status bar tracker to workspace focus changes and settings, then starts it.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'

export const registerStatusBar = async (orca: OrcaWorkerApi, ctx: WorkerContext): Promise<void> => {
  const { tracker } = ctx

  orca.events.on('workspace.changed', (event) => tracker.followFocus(event.context))
  const announceSettings = (): void => orca.panels.post('settings.changed', {})
  orca.settings.onDidChange(() => {
    announceSettings()
    void tracker.applySettings()
  })

  await tracker.applySettings()
  let startContext: Parameters<typeof tracker.followFocus>[0] = null
  try {
    startContext = await orca.host.call('workspace.readContext')
  } catch {
    // Without a focus report the bar simply waits for the first workspace change.
  }
  await tracker.followFocus(startContext)
}
