// Reads the plugin's settings into the panel state.
import { $ } from '../core/ui/dom.utils.ts'
import { state } from './panel.store.ts'

const MIN_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 5000

/** Applies logPageSize and diffOpen. A new page size affects the next page loaded, not the log shown. */
export const readSettings = async (): Promise<void> => {
  const pageSize = Number(await orca.settings.get('logPageSize').catch(() => 0))
  if (pageSize >= MIN_PAGE_SIZE) state.pageSize = Math.min(pageSize, MAX_PAGE_SIZE)
  const diffOpen = await orca.settings.get('diffOpen').catch(() => 'tab')
  state.diffInTab = diffOpen !== 'panel'
  $('#changesView').classList.toggle('is-tab-diff', state.diffInTab)
}
