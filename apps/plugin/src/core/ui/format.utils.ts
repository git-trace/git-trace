// Text formatting shared by the panel and the merge editor.
import { LANE_COLORS } from './ui.constants.ts'

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapes text for HTML content and attribute values. */
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

export const formatSize = (n: number): string => {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** "Today 14:05", "Yesterday 09:12" or the locale date and time. */
export const formatDate = (ms: number, now = new Date()): string => {
  const d = new Date(ms)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (ms >= startOfToday) return `Today ${time}`
  if (ms >= startOfToday - 86_400_000) return `Yesterday ${time}`
  return `${d.toLocaleDateString()} ${time}`
}

/** The date column of a narrow panel: the time for today and yesterday, else the date alone. */
export const shortDate = (ms: number, narrow: boolean): string => {
  const s = formatDate(ms)
  if (!narrow) return s
  return s.replace(/^(Today|Yesterday) /, '').replace(/ \d{1,2}:\d{2}.*$/, '') || s
}

export const relativeTime = (ms: number, now = Date.now()): string => {
  const s = Math.round((now - ms) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${plural(d, 'day')} ago`
  return new Date(ms).toLocaleDateString()
}

export const initials = (name: string): string => {
  const parts = String(name ?? '?')
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
  return (
    (parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')
  ).toUpperCase()
}

/** A stable colour per person, for avatars. */
export const nameColor = (name: string): string => {
  let h = 0
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return LANE_COLORS[h % LANE_COLORS.length]
}

export const laneColor = (i: number): string => LANE_COLORS[i % LANE_COLORS.length]

export const splitPath = (p: string): { name: string; dir: string } => {
  const i = p.lastIndexOf('/')
  return i < 0 ? { name: p, dir: '' } : { name: p.slice(i + 1), dir: p.slice(0, i) }
}

/** The last non-empty lines of git's output, for a toast. */
export const lastLines = (text: string | undefined, n = 6): string =>
  (text ?? '')
    .split('\n')
    .filter((l) => l.trim())
    .slice(-n)
    .join('\n')

/** Short form of a revision for titles: 8 characters of a full hash, else the name. */
export const shortRev = (rev: string): string =>
  /^[0-9a-f]{40}$/.test(rev) ? rev.slice(0, 8) : rev
