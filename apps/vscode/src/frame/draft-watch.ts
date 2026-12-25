// The page's draft of unfinished work, for the extension host. The page says how to read its draft;
// this asks again after every step that may have changed it and reports each new one, so that the host
// can mark the tab as unsaved and has something to save. (VS Code never fires `beforeunload` for a
// webview, so the page cannot ask for itself.)

/** The part of `window` used here. */
export type StepSource = {
  addEventListener(type: string, listener: () => void, capture: boolean): void
}

/** Long enough for the page to have handled the click, key or reply that led to the check. */
const SETTLE_MS = 100
const STEPS = ['input', 'click', 'keyup']

export const watchDraft = (page: StepSource, report: (draft: string | null) => void) => {
  let current: (() => unknown) | null = null
  let reported: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const compare = (): void => {
    const value = current?.() ?? null
    const draft = value === null ? null : JSON.stringify(value)
    if (draft === reported) return
    reported = draft
    report(draft)
  }

  const check = (): void => {
    if (!current) return
    clearTimeout(timer)
    timer = setTimeout(compare, SETTLE_MS)
  }
  for (const step of STEPS) page.addEventListener(step, check, true)

  return {
    check,
    /** Asks now, without waiting for a step to settle. */
    compare,
    /** What the host already has: only a draft that differs from it is reported. */
    known: (draft: string | null): void => void (reported = draft),
    keep: (read: () => unknown): void => void (current = read),
  }
}
