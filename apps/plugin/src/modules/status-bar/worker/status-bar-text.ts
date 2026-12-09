// What the status bar item says about a repository: its text, colour and tooltip.
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'

export type BarStatus = Omit<RepoStatus, 'inProgress'>
export type BarFields = {
  visible: boolean
  text?: string
  tone?: 'neutral' | 'accent' | 'warning'
  tooltip?: string
}

export const countOf = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

const headline = (st: BarStatus): string => {
  const fallback = st.oid ? 'detached ' + st.oid.slice(0, 8) : 'no commits'
  return st.branch ?? fallback
}

const toneOf = (st: BarStatus): NonNullable<BarFields['tone']> => {
  if (st.behind) return 'warning'
  return st.ahead ? 'accent' : 'neutral'
}

/** Text, tone and tooltip of the status bar item for one repository status. */
export const describeStatus = (repoName: string, st: BarStatus): BarFields => {
  const head = headline(st)
  const dirty = st.files.length
  const arrows = [st.ahead ? `↑${st.ahead}` : '', st.behind ? `↓${st.behind}` : ''].filter(Boolean)
  const lines = [`${repoName}: ${head}`]
  if (st.upstream)
    lines.push(`Tracking ${st.upstream}`, `${st.ahead} outgoing, ${st.behind} incoming`)
  else lines.push('No upstream branch')
  // Untracked files are not scanned for the bar (slow on big trees), so it never claims "clean".
  lines.push(
    dirty ? countOf(dirty, 'changed file') : 'No changes to tracked files',
    'Click to fetch',
  )
  return {
    visible: true,
    text: [head, ...arrows].join(' ') + (dirty ? ' *' : ''),
    tone: toneOf(st),
    tooltip: lines.join('\n'),
  }
}
