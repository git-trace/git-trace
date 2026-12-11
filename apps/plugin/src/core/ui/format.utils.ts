// Text formatting shared by the panel and the editor tabs: escaping, sizes, dates and names.
import { LANE_COLORS } from './ui.constants.ts'

const HTML_ENTITIES = new Map<string, string>([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
])

/** Escapes text for use in HTML content and in quoted attribute values. */
export const esc = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ENTITIES.get(ch) ?? ch)

/** "1 file", "3 files". */
export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`

const KIB = 1024
const MIB = KIB * KIB

/** A byte count as "512 B", "1.5 KB" or "3.2 MB". */
export const formatSize = (bytes: number): string => {
  if (bytes < KIB) return `${bytes} B`
  const [amount, unit] = bytes < MIB ? [bytes / KIB, 'KB'] : [bytes / MIB, 'MB']
  return `${amount.toFixed(1)} ${unit}`
}

const DAY_MS = 86_400_000

const startOfDay = (day: Date): number =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()

/** "Today 14:05", "Yesterday 09:12", or the locale date followed by the time. */
export const formatDate = (ms: number, now = new Date()): string => {
  const when = new Date(ms)
  const clock = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const midnight = startOfDay(now)
  let day: string
  if (ms >= midnight) day = 'Today'
  else if (ms >= midnight - DAY_MS) day = 'Yesterday'
  else day = when.toLocaleDateString()
  return `${day} ${clock}`
}

/** The date column of a narrow panel: just the time for today and yesterday, else just the date. */
export const shortDate = (ms: number, narrow: boolean): string => {
  const full = formatDate(ms)
  if (!narrow) return full
  // Drop either the leading day word or the trailing clock time, whichever the string has.
  const part = full.replace(/^(?:Today|Yesterday) | \d{1,2}:\d{2}.*$/g, '')
  return part || full
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", and the locale date after a month. */
export const relativeTime = (ms: number, now = Date.now()): string => {
  const secs = Math.round((now - ms) / 1000)
  if (secs < 60) return 'just now'
  const mins = Math.round(secs / 60)
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days < 30 ? `${plural(days, 'day')} ago` : new Date(ms).toLocaleDateString()
}

const NAME_BREAK = /[\s._-]+/

/** Up to two capital letters for an avatar: first letters of the first and the last word. */
export const initials = (name: string): string => {
  const words = String(name ?? '?')
    .trim()
    .split(NAME_BREAK)
    .filter(Boolean)
  const head = words[0]?.[0] ?? '?'
  const tail = words.length > 1 ? words[words.length - 1][0] : ''
  return (head + tail).toUpperCase()
}

/** The same colour for the same person every time (a string hash picks from the palette). */
export const nameColor = (name: string): string => {
  let hash = 0
  for (const ch of String(name)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return LANE_COLORS[hash % LANE_COLORS.length]
}

export const laneColor = (lane: number): string => LANE_COLORS[lane % LANE_COLORS.length]

/** A path split at its last slash into file name and folder. */
export const splitPath = (p: string): { name: string; dir: string } => {
  const cut = p.lastIndexOf('/')
  if (cut < 0) return { name: p, dir: '' }
  return { name: p.slice(cut + 1), dir: p.slice(0, cut) }
}

/** The last n non-blank lines of git output, for showing in a toast. */
export const lastLines = (text: string | undefined, n = 6): string => {
  const lines = (text ?? '').split('\n').filter((line) => line.trim() !== '')
  return lines.slice(-n).join('\n')
}

/** A revision for a title: the first 8 characters of a full hash, a full ref name without its root. */
export const shortRev = (rev: string): string =>
  /^[0-9a-f]{40}$/.test(rev) ? rev.slice(0, 8) : rev.replace(/^refs\/(?:heads|tags|remotes)\//, '')
