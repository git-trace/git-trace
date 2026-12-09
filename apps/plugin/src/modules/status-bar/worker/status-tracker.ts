// The status bar branch indicator and background fetch for the focused repository. It also tells
// panels when the repository changed outside them (a terminal commit, a checkout in another tool).
import type { OrcaWorkerApi } from 'orca/worker'
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { localWorkspaces, matchFocused, projectOf } from '../../workspaces/worker/workspaces.ts'

type Status = Omit<RepoStatus, 'inProgress'>
type FocusContext = { workspaceId?: string; branch: string; displayName: string } | null
type BarFields = {
  visible: boolean
  text?: string
  tone?: 'neutral' | 'accent' | 'warning'
  tooltip?: string
}

const NETWORK_TIMEOUT = 180_000

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** Text, tone and tooltip of the status bar item for one status. */
export const describeStatus = (name: string, st: Status): BarFields => {
  const label = st.branch ?? (st.oid ? `detached ${st.oid.slice(0, 8)}` : 'no commits')
  const parts = [label]
  if (st.ahead) parts.push(`↑${st.ahead}`)
  if (st.behind) parts.push(`↓${st.behind}`)
  const changed = st.files.length
  const tooltip = [
    `${name}: ${label}`,
    st.upstream ? `Tracking ${st.upstream}` : 'No upstream branch',
    st.upstream ? `${st.ahead} outgoing, ${st.behind} incoming` : null,
    // Untracked files are not scanned here (slow on big trees), so never claim "clean".
    changed ? plural(changed, 'changed file') : 'No changes to tracked files',
    'Click to fetch',
  ]
    .filter(Boolean)
    .join('\n')
  return {
    visible: true,
    text: parts.join(' ') + (changed ? ' *' : ''),
    tone: st.behind ? 'warning' : st.ahead ? 'accent' : 'neutral',
    tooltip,
  }
}

export const createStatusTracker = (orca: OrcaWorkerApi) => {
  let repo: string | null = null
  let name = ''
  let running: Promise<Status | undefined> | null = null
  let again = false
  let fetching: Promise<void> | null = null
  let scheduleGen = 0
  let lastSig = { repo: '', sig: '' }
  const lastBehind = new Map<string, number>()
  let statusTimer: ReturnType<typeof setInterval> | null = null
  let fetchTimer: ReturnType<typeof setInterval> | null = null

  const setting = async <T>(key: string, fallback: T): Promise<T> => {
    try {
      return ((await orca.settings.get(key)) as T) ?? fallback
    } catch {
      return fallback
    }
  }

  const show = async (fields: BarFields): Promise<void> => {
    try {
      await orca.host.call('statusBar.update', { id: 'branch', ...fields })
    } catch (err) {
      orca.log(`statusBar.update failed: ${(err as Error)?.message ?? err}`)
    }
  }

  const refreshOnce = async (): Promise<Status | undefined> => {
    const target = repo
    if (!target) {
      await show({ visible: false })
      return undefined
    }
    try {
      const st = parseStatus(
        await runGit(
          target,
          ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no'],
          { timeoutMs: 20_000 },
        ),
      )
      // Focus moved while git ran: this status is the previous repository's.
      if (repo !== target) {
        again = true
        return undefined
      }
      const sig = JSON.stringify([st.branch, st.oid, st.upstream, st.ahead, st.behind, st.files])
      if (lastSig.repo === target && lastSig.sig !== sig)
        orca.panels.post('repo.changed', { repo: target, external: true })
      lastSig = { repo: target, sig }
      await show(describeStatus(name, st))
      return st
    } catch (err) {
      if (repo !== target) {
        again = true
        return undefined
      }
      await show({
        visible: true,
        text: 'Git: unavailable',
        tone: 'neutral',
        tooltip: String((err as Error)?.message ?? err),
      })
      return undefined
    }
  }

  /** A call while one runs is not dropped: the running one goes round again with the new repository. */
  const refresh = (): Promise<Status | undefined> => {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      let st: Status | undefined
      do {
        again = false
        st = await refreshOnce()
      } while (again)
      return st
    })().finally(() => (running = null))
    return running
  }

  const notifyBehind = async (target: string, st: Status): Promise<void> => {
    if (!st.branch || !(await setting('notifyBehind', true))) return
    const key = `${target}\n${st.branch}`
    if (st.behind > (lastBehind.get(key) ?? 0)) {
      void orca.host
        .call('notifications.show', {
          title: `${st.branch} is ${plural(st.behind, 'commit')} behind`,
          body: `${name}: new commits on ${st.upstream ?? 'its upstream'}`,
        })
        .catch(() => undefined)
    }
    lastBehind.set(key, st.behind)
  }

  const fetchOnce = async (quiet: boolean): Promise<void> => {
    const target = repo
    if (!target) return
    try {
      await runGit(target, ['fetch', '--all', '--prune', '--quiet'], { timeoutMs: NETWORK_TIMEOUT })
    } catch (err) {
      if (!quiet) throw err
      orca.log(`auto-fetch failed: ${(err as Error)?.message ?? err}`)
      return
    }
    const st = await refresh()
    orca.panels.post('repo.changed', { repo: target, reason: 'fetch' })
    if (quiet && st && repo === target) await notifyBehind(target, st)
  }

  /** One fetch at a time: an auto-fetch is skipped while one runs, a requested fetch waits for it. */
  const fetchNow = async (quiet: boolean): Promise<void> => {
    if (fetching && quiet) return
    while (fetching) await fetching
    const run = fetchOnce(quiet)
    const done = run.then(
      () => undefined,
      () => undefined,
    )
    fetching = done
    void done.then(() => {
      if (fetching === done) fetching = null
    })
    return run
  }

  const reschedule = async (): Promise<void> => {
    const gen = ++scheduleGen
    const statusSec = Number(await setting('statusRefreshSeconds', 30))
    const fetchMin = Number(await setting('autoFetchMinutes', 15))
    // Two overlapping calls would both set timers: only the newest one may.
    if (gen !== scheduleGen) return
    if (statusTimer) clearInterval(statusTimer)
    if (fetchTimer) clearInterval(fetchTimer)
    statusTimer = statusSec > 0 ? setInterval(() => void refresh(), statusSec * 1000) : null
    fetchTimer = fetchMin > 0 ? setInterval(() => void fetchNow(true), fetchMin * 60_000) : null
  }

  const focus = async (context: FocusContext): Promise<void> => {
    try {
      const usable = await localWorkspaces(orca)
      // Settings or another full page: keep showing the last repository.
      if (!context) return
      const current = usable.find((w) => w.path === repo)
      const ws = usable.find((w) => w.id === matchFocused(usable, context, current?.id ?? null))
      // A folder that is not Git keeps the last repository, as the panel does.
      if (ws && (await projectOf(ws.path)).git) {
        repo = ws.path
        name = ws.name
      }
    } catch (err) {
      orca.log(`workspace.list failed: ${(err as Error)?.message ?? err}`)
    }
    await refresh()
  }

  const stop = (): void => {
    if (statusTimer) clearInterval(statusTimer)
    if (fetchTimer) clearInterval(fetchTimer)
  }

  return { focus, refresh, fetchNow, reschedule, stop, repo: () => repo }
}

export type StatusTracker = ReturnType<typeof createStatusTracker>
