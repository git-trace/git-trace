// Requests to the plugin's worker, with a busy count for the spinner. Orca accepts only plain JSON,
// so undefined fields (a missing oldPath) are dropped before sending.
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'

const busyListeners = new Set<(busy: boolean) => void>()
let busy = 0

let shown = false
let showTimer = 0
const emit = (on: boolean): void => {
  if (shown === on) return
  shown = on
  for (const fn of busyListeners) fn(on)
}

/** Quick background reads never flash the spinner: it shows after 300ms of work. */
const setBusy = (delta: number): void => {
  busy += delta
  clearTimeout(showTimer)
  if (busy > 0) showTimer = setTimeout(() => emit(busy > 0), shown ? 0 : 300)
  else emit(false)
}

export const onBusy = (fn: (busy: boolean) => void): void => {
  busyListeners.add(fn)
}

/** Orca caps a request at two minutes. */
const MAX_TIMEOUT = 120_000

/** A write gets all the time there is: the worker answers a little before the end of it. */
const defaultTimeout = (name: string): number => (name === 'git.action' ? MAX_TIMEOUT : 60_000)

/** `quiet` keeps a background read off the busy spinner. */
export const request = async <K extends keyof PluginRequests>(
  name: K,
  input?: PluginRequestInput<K>,
  timeoutMs = defaultTimeout(name),
  quiet = false,
): Promise<PluginRequestOutput<K>> => {
  if (!quiet) setBusy(1)
  try {
    const payload = JSON.parse(JSON.stringify(input ?? {})) as PluginRequestInput<K>
    const call = orca.plugin.request as (
      n: K,
      i: PluginRequestInput<K>,
      o: { timeoutMs: number },
    ) => Promise<PluginRequestOutput<K>>
    return await call(name, payload, { timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT) })
  } finally {
    if (!quiet) setBusy(-1)
  }
}

/** A readable message from anything a request rejects with. */
export const errorText = (err: unknown): string => String((err as Error)?.message ?? err)
