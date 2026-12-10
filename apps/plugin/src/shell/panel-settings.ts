// Reads the plugin's settings into the panel state.
import { $ } from '../core/ui/dom.utils.ts'
import { announceAvatarChange } from '../modules/avatars/ui/avatars.store.ts'
import { state } from './panel.store.ts'

const MIN_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 5000

/**
 * Applies logPageSize, diffOpen, authorAvatars and commitMessageAi. A new page size affects the next
 * page loaded, not the log shown.
 */
export const readSettings = async (): Promise<void> => {
  const pageSize = Number(await orca.settings.get('logPageSize').catch(() => 0))
  if (pageSize >= MIN_PAGE_SIZE) state.pageSize = Math.min(pageSize, MAX_PAGE_SIZE)
  const diffOpen = await orca.settings.get('diffOpen').catch(() => 'tab')
  state.diffInTab = diffOpen !== 'panel'
  const avatarsOn = (await orca.settings.get('authorAvatars').catch(() => true)) !== false
  if (avatarsOn !== state.authorAvatars) {
    state.authorAvatars = avatarsOn
    announceAvatarChange()
  }
  $('#changesView').classList.toggle('is-tab-diff', state.diffInTab)
  const commitAi = await orca.settings.get('commitMessageAi').catch(() => 'auto')
  $('#commitAiBtn').hidden = commitAi === 'off'
}
