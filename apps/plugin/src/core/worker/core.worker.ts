// Registers what no single module owns: git writes and showing a view in the panel.
import type { OrcaWorkerApi } from 'orca/worker'
import type { ViewRequest } from '#src/core/shared/view.types.ts'
import type { WorkerContext } from '#src/core/worker/worker.types.ts'
import { repoOf, safe } from './handler.utils.ts'
import { revealPanel } from './reveal-panel.ts'

// Git output returned to the panel is cut to this many characters.
const OUTPUT_LIMIT = 4000

export const registerCore = (orca: OrcaWorkerApi, ctx: WorkerContext): void => {
  orca.panels.handle(
    'git.action',
    safe(async (i, panelId) => {
      const result = await ctx.act(repoOf(i), i, panelId)
      const text = typeof result === 'string' ? result : ''
      return { output: text.trim().slice(0, OUTPUT_LIMIT) }
    }),
  )
  orca.panels.handle(
    'ui.show',
    safe(async (i: ViewRequest) => {
      ctx.show(i)
      if (i.reveal) await revealPanel('git')
      return { shown: true }
    }),
  )
  // A panel that was not loaded when a command asked for a view collects it here.
  orca.panels.handle('ui.pending', () => ({ view: ctx.takePending() }))
}
