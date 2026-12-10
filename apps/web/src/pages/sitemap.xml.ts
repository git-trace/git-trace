// Sitemap for search engines: every page in both languages, each listing its translations.
import { ROUTE_NAMES } from '@/constants/routes.constants'
import { getRoutePath, LOCALES } from '@/i18n/utils'
import type { APIRoute } from 'astro'

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => new URL(path, site).href
  const entries = Object.values(ROUTE_NAMES).flatMap((name) => {
    const links = LOCALES.map(
      (locale) =>
        `<xhtml:link rel="alternate" hreflang="${locale}" href="${url(getRoutePath(name, locale))}"/>`,
    ).join('')
    return LOCALES.map(
      (locale) => `<url><loc>${url(getRoutePath(name, locale))}</loc>${links}</url>`,
    )
  })
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    '</urlset>',
  ].join('\n')
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
}
