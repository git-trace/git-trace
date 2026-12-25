// The status bar branch indicator and background fetch for the focused repository. It also tells
// panels when the repository changed outside them (a terminal commit, a checkout in another tool).
import type { OrcaWorkerApi } from 'orca/worker'
import { parseStatus } from '../../changes/worker/status.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { writeGit } from '../../../core/worker/git-write.ts'
import { matchFocused, type FocusContext } from '../../workspaces/worker/focus-match.ts'
import { localWorkspaces, projectOf } from '../../workspaces/worker/workspaces.ts'
import { countOf, describeStatus, type BarFields, type BarStatus } from './status-bar-text.ts'

export { describeStatus } from './status-bar-text.ts'

const BAR_ITEM_ID = 'branch'
const STATUS_TIMEOUT_MS = 20_000

// `-z` records, branch header, tracked files only: untracked scanning is slow on large trees.
const STATUS_ARGS = ['status', '-z', '--branch', '--porcelain=v2', '--untracked-files=no']
const FETCH_ARGS = ['fetch', '--quiet', '--all', '--prune']

const reasonOf = (err: unknown): string => String((err as Error)?.message ?? err)
const ignore = (): void => undefined

export const createStatusTracker = (orca: OrcaWorkerApi) => {
  /** The repository the bar describes, and the workspace name shown for it. */
  let shownRepo: string | null = null
  let shownName = ''
  /** Focus reports are numbered: a slow answer to an older one never replaces that of a newer one. */
  let focusReports = 0
  let shownReport = 0

  let inflight: Promise<BarStatus | undefined> | null = null
  let rerunRequested = false
  /** The fetch under way in each repository. One can take any time, and does not hold up the others. */
  const fetching = new Map<string, Promise<void>>()
  let timerGeneration = 0
  let statusTimer: ReturnType<typeof setInterval> | null = null
  let fetchTimer: ReturnType<typeof setInterval> | null = null
  let lastSeen: { repo: string; print: string } | null = null
  /** Commits behind upstream already announced, per repository and branch. */
  const announcedBehind = new Map<string, number>()

  const readSetting = async <T>(key: string, fallback: T): Promise<T> => {
    try {
      const value = (await orca.settings.get(key)) as T | null | undefined
      return value ?? fallback
    } catch {
      return fallback
    }
  }

  const paint = async (fields: BarFields): Promise<void> => {
    try {
      await orca.host.call('statusBar.update', { ...fields, id: BAR_ITEM_ID })
    } catch (err) {
      orca.log(`statusBar.update failed: ${reasonOf(err)}`)
    }
  }

  /** Tells panels the repository moved under them, once the picture differs from the last one. */
  const noteExternalChange = (target: string, st: BarStatus): void => {
    const print = JSON.stringify({
      head: [st.branch, st.oid],
      tracking: [st.upstream, st.ahead, st.behind],
      files: st.files,
    })
    if (lastSeen && lastSeen.repo === target && lastSeen.print !== print) {
      const change = { external: true, repo: target }
      orca.panels.post('repo.changed', change)
    }
    lastSeen = { repo: target, print }
  }

  /** One status read. If the focus moved meanwhile its answer belongs to another repository. */
  const probe = async (): Promise<BarStatus | undefined> => {
    const target = shownRepo
    if (!target) {
      await paint({ visible: false })
      return undefined
    }
    try {
      const raw = await runGit(target, STATUS_ARGS, { timeoutMs: STATUS_TIMEOUT_MS })
      const st = parseStatus(raw)
      if (shownRepo !== target) {
        rerunRequested = true
        return undefined
      }
      noteExternalChange(target, st)
      await paint(describeStatus(shownName, st))
      return st
    } catch (err) {
      if (shownRepo !== target) {
        rerunRequested = true
        return undefined
      }
      await paint({
        visible: true,
        text: 'Git: unavailable',
        tone: 'neutral',
        tooltip: reasonOf(err),
      })
      return undefined
    }
  }

  const settle = async (): Promise<BarStatus | undefined> => {
    let latest: BarStatus | undefined
    do {
      rerunRequested = false
      latest = await probe()
    } while (rerunRequested)
    return latest
  }

  /** A call while one is running is not dropped: that run goes round again for the new repository. */
  const refresh = (): Promise<BarStatus | undefined> => {
    if (inflight) {
      rerunRequested = true
      return inflight
    }
    inflight = settle().finally(() => {
      inflight = null
    })
    return inflight
  }

  const announceBehind = async (target: string, st: BarStatus): Promise<void> => {
    if (!st.branch || !(await readSetting('notifyBehind', true))) return
    const slot = `${target}\n${st.branch}`
    const before = announcedBehind.get(slot) ?? 0
    announcedBehind.set(slot, st.behind)
    if (st.behind <= before) return
    const note = {
      title: `${st.branch} is ${countOf(st.behind, 'commit')} behind`,
      body: `${shownName}: new commits on ${st.upstream ?? 'its upstream'}`,
    }
    orca.host.call('notifications.show', note).catch(ignore)
  }

  const fetchRepo = async (target: string, quiet: boolean): Promise<void> => {
    try {
      // Not ended after a while either: on Windows that would leave a lock on the refs behind.
      await writeGit(target, FETCH_ARGS, { background: quiet })
    } catch (err) {
      if (quiet) {
        orca.log(`auto-fetch failed: ${reasonOf(err)}`)
        return
      }
      throw err
    }
    const after = await refresh()
    const fetched = { reason: 'fetch', repo: target }
    orca.panels.post('repo.changed', fetched)
    if (quiet && after && shownRepo === target) await announceBehind(target, after)
  }

  /**
   * Fetches of one repository never overlap: a background one is skipped while another runs; a requested
   * one queues.
   */
  const fetchNow = async (quiet: boolean): Promise<void> => {
    const target = shownRepo
    if (!target || (quiet && fetching.has(target))) return
    while (fetching.has(target)) await fetching.get(target)
    const job = fetchRepo(target, quiet)
    const turn = job.then(ignore, ignore)
    fetching.set(target, turn)
    void turn.then(() => fetching.delete(target))
    return job
  }

  const everyMs = (ms: number, task: () => void): ReturnType<typeof setInterval> | null =>
    ms > 0 ? setInterval(task, ms) : null

  const stop = (): void => {
    for (const timer of [statusTimer, fetchTimer]) if (timer) clearInterval(timer)
    statusTimer = null
    fetchTimer = null
  }

  /** (Re)starts the polling timers from the settings. Only the newest of overlapping calls wins. */
  const applySettings = async (): Promise<void> => {
    const generation = ++timerGeneration
    const [seconds, minutes] = (
      await Promise.all([
        readSetting('statusRefreshSeconds', 30),
        readSetting('autoFetchMinutes', 15),
      ])
    ).map(Number)
    if (generation !== timerGeneration) return
    stop()
    statusTimer = everyMs(seconds * 1000, () => void refresh())
    fetchTimer = everyMs(minutes * 60_000, () => void fetchNow(true))
  }

  /** The workspace Orca focused, when it is a Git project (a plain folder keeps the last repository). */
  const gitWorkspaceFor = async (context: NonNullable<FocusContext>) => {
    const local = await localWorkspaces(orca)
    const shown = local.find((w) => w.path === shownRepo)
    const id = matchFocused(local, context, shown?.id ?? null)
    const focused = local.find((w) => w.id === id)
    return focused && (await projectOf(focused.path)).git ? focused : undefined
  }

  const followFocus = async (context: FocusContext): Promise<void> => {
    const report = ++focusReports
    try {
      // Settings or another full page reports no context: keep showing the last repository as is.
      if (!context) return
      const focused = await gitWorkspaceFor(context)
      if (focused && report > shownReport) {
        shownReport = report
        shownRepo = focused.path
        shownName = focused.name
      }
    } catch (err) {
      orca.log(`workspace.list failed: ${reasonOf(err)}`)
    }
    await refresh()
  }

  return { followFocus, refresh, fetchNow, applySettings, stop, repo: () => shownRepo }
}

export type StatusTracker = ReturnType<typeof createStatusTracker>
