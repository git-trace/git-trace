// Fixed parts of the home page that do not change with the language: which screenshot each feature
// shows and the part of it in view (CSS pixels from the top left of the 1x screen, and the height of
// the crop), which features get a row and which a card, and the icon of each detail.
import type { IconName } from '@/constants/icons.constants'
import type { FeatureId } from '@/types/home.types'

/** panel: the screenshot is the narrow sidebar panel, so its frame keeps the panel's width. */
export type FeatureShot = { shot: string; x: number; y: number; h: number; panel: boolean }

export const FEATURE_SHOTS: Record<FeatureId, FeatureShot> = {
  log: { shot: 'log', x: 0, y: 0, h: 560, panel: true },
  board: { shot: 'board', x: 0, y: 0, h: 560, panel: true },
  merge: { shot: 'merge', x: 0, y: 0, h: 540, panel: false },
  changes: { shot: 'changes', x: 0, y: 70, h: 260, panel: true },
  blame: { shot: 'blame', x: 0, y: 0, h: 260, panel: false },
  diff: { shot: 'diff', x: 0, y: 30, h: 260, panel: false },
  switcher: { shot: 'switcher', x: 0, y: 0, h: 260, panel: true },
}

export const FEATURE_ROWS: FeatureId[] = ['log', 'board', 'merge']
export const FEATURE_CARDS: FeatureId[] = ['changes', 'blame', 'diff', 'switcher']

/** Icons of the details list, in the order of its items. */
export const DETAIL_ICONS: IconName[] = [
  'package',
  'rows',
  'keyboard',
  'terminal',
  'refresh',
  'lock',
]
