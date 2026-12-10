// Lets every crawler in and points it at the sitemap.
import { withBase } from '@/i18n/utils'
import type { APIRoute } from 'astro'

export const GET: APIRoute = ({ site }) =>
  new Response(
    `User-agent: *\nAllow: /\n\nSitemap: ${new URL(withBase('/sitemap.xml'), site).href}\n`,
  )
