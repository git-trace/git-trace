// Named routes of the site and the anchors of the home page's sections. Links are built from these
// names through getRoutePath (i18n/utils.ts), never from path strings written in a component.
export const ROUTE_NAMES = {
  home: 'home',
  docs: 'docs',
  changelog: 'changelog',
} as const

export type RouteName = (typeof ROUTE_NAMES)[keyof typeof ROUTE_NAMES]

export const ROUTE_PATHS: Record<RouteName, string> = {
  home: '/',
  docs: '/docs',
  changelog: '/changelog',
}

/** Sections of the home page that other pages and the first screen link to. */
export const SECTION_IDS = {
  demo: 'demo',
  features: 'features',
  install: 'install',
  support: 'support',
  faq: 'faq',
} as const

/** Sections of the docs page. */
export const DOC_SECTION_IDS = {
  install: 'install',
  commands: 'commands',
  keyboard: 'keyboard',
  settings: 'settings',
} as const
