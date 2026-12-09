// Wires the status bar tracker to workspace focus changes and settings, then starts it.
import type { OrcaWorkerApi } from 'orca/worker'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'

export const registerStatusBar = async (orca: OrcaWorkerApi, ctx: WorkerContext): Promise<void> => {
  const { tracker } = ctx
  orca.events.on('workspace.changed', ({ context }) => tracker.focus(context))
  orca.settings.onDidChange(() => {
    void tracker.reschedule()
    orca.panels.post('settings.changed', {})
  })

  await tracker.reschedule()
  await tracker.focus(await orca.host.call('workspace.readContext').catch(() => null))
}
