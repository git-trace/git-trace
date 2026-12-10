// i18n and URL helpers for Git Trace web (en default at /, vi at /vi), all under the site's base path.
import { ROUTE_PATHS, type RouteName } from '@/constants/routes.constants'
import { en, type Dictionary } from './en'
import { vi } from './vi'

export type Locale = 'en' | 'vi'

export const LOCALES: Locale[] = ['en', 'vi']

const dictionaries: Record<Locale, Dictionary> = { en, vi }

// '/git-trace' on GitHub Pages, '' on a custom domain; no trailing slash so paths join cleanly.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

export const getDict = (locale: Locale): Dictionary => dictionaries[locale]

/** A site path or a file in public/, prefixed with the base path. */
export const withBase = (path: string): string =>
  `${BASE}${path.startsWith('/') ? path : `/${path}`}`

/** The page a path points to, without the base path and the /vi prefix. */
export const logicalPath = (path: string): string =>
  path.slice(path.startsWith(BASE) ? BASE.length : 0).replace(/^\/vi(?=\/|$)/, '') || '/'

export const localizePath = (path: string, locale: Locale): string => {
  const clean = path.startsWith('/') ? path : `/${path}`
  if (locale === 'en') return withBase(clean)
  return withBase(clean === '/' ? '/vi' : `/vi${clean}`)
}

/** The address of a named route in a locale, with an optional section anchor. */
export const getRoutePath = (name: RouteName, locale: Locale, hash?: string): string => {
  const path = localizePath(ROUTE_PATHS[name], locale)
  return hash ? `${path}#${hash}` : path
}

export const switchLocalePath = (currentPath: string, targetLocale: Locale): string => {
  // The hash is split off first so the /vi prefix check sees only the path.
  const [rawPath, hash] = currentPath.split('#')
  const next = localizePath(logicalPath(rawPath), targetLocale)
  return hash ? `${next}#${hash}` : next
}
