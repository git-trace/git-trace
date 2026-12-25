// Public surface of the Changes tab. The tab is split by concern: changes.list (list and selection),
// changes.diff-pane, changes.sync (status refresh) and changes.events (mouse handling).
export { initChanges } from './changes.events.ts'
export { selectFirstChange } from './changes.list.ts'
export { loadStatus, refreshStashes, resetChanges } from './changes.sync.ts'
