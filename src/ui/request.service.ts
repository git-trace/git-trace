// Requests to the plugin's worker, with a busy count for the spinner. Orca accepts only plain JSON,
// so undefined fields (a missing oldPath) are dropped before sending.
import type { PluginRequestInput, PluginRequestOutput, PluginRequests } from 'orca'

const busyListeners = new Set<(busy: boolean) => void>()
let busy = 0

const setBusy = (delta: number): void => {
  const before = busy > 0
  busy += delta
  if (before !== busy > 0) for (const fn of busyListeners) fn(busy > 0)
}

export const onBusy = (fn: (busy: boolean) => void): void => {
  busyListeners.add(fn)
}

/** Orca caps a request at two minutes. */
const MAX_TIMEOUT = 120_000

export const request = async <K extends keyof PluginRequests>(
  name: K,
  input?: PluginRequestInput<K>,
  timeoutMs = 60_000,
): Promise<PluginRequestOutput<K>> => {
  setBusy(1)
  try {
    const payload = JSON.parse(JSON.stringify(input ?? {})) as PluginRequestInput<K>
    const call = orca.plugin.request as (
      n: K,
      i: PluginRequestInput<K>,
      o: { timeoutMs: number },
    ) => Promise<PluginRequestOutput<K>>
    return await call(name, payload, { timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT) })
  } finally {
    setBusy(-1)
  }
}

/** A readable message from anything a request rejects with. */
export const errorText = (err: unknown): string => String((err as Error)?.message ?? err)

/** The stable code a worker handler threw with, if any. */
export const errorCode = (err: unknown): string => String((err as { code?: string })?.code ?? '')
