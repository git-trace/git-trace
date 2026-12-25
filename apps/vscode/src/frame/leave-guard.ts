// A page asks for confirmation before it closes with `beforeunload`, which VS Code never fires for a
// webview. This keeps the listeners the page adds and asks them after every step that may have
// changed the answer, so the extension host knows whether the tab holds unsaved work.

type Leaving = { preventDefault(): void }
type Listener = (event: Leaving) => unknown

/** The part of `window` used here. */
export type GuardedWindow = {
  addEventListener(type: string, listener: unknown, options?: unknown): void
}

/** Long enough for the page to have handled the click, key or reply that led to the check. */
const SETTLE_MS = 100
const STEPS = ['input', 'click', 'keyup']

export const watchLeaveGuard = (
  page: GuardedWindow,
  report: (unsaved: boolean) => void,
): { check: () => void } => {
  const guards = new Set<Listener>()
  let reported = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const ask = (): void => {
    let unsaved = false
    for (const guard of guards) guard({ preventDefault: () => (unsaved = true) })
    if (unsaved === reported) return
    reported = unsaved
    report(unsaved)
  }

  const check = (): void => {
    if (guards.size === 0) return
    clearTimeout(timer)
    timer = setTimeout(ask, SETTLE_MS)
  }

  const add = page.addEventListener.bind(page)
  page.addEventListener = (type, listener, options) => {
    if (type === 'beforeunload' && typeof listener === 'function') guards.add(listener as Listener)
    add(type, listener, options)
  }
  for (const step of STEPS) add(step, check, true)
  return { check }
}
