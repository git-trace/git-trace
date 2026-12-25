// Helpers for request handlers: the repository a request names, how failures reach the panel, and
// trimming git output to its tail.
import { GitError } from './git-runner.ts'

/** The repository path of a request; a handler cannot run without one. */
export const repoOf = (input: unknown): string => {
  const { repo } = (input ?? {}) as { repo?: unknown }
  if (typeof repo === 'string' && repo !== '') return repo
  throw new GitError('No repository selected')
}

type CodedError = Error & { code: string }

/** The error the panel receives: a readable message plus a stable code. */
const toPanelError = (err: unknown): CodedError => {
  const out = new Error((err as Error)?.message ?? String(err)) as CodedError
  out.code = (err as { code?: string })?.code ?? 'action_failed'
  return out
}

type RequestContext = { panel?: { id: string }; signal?: AbortSignal }

/**
 * Wraps a handler so that any failure is thrown as a panel error. The handler gets the id of the panel
 * that asks, and a signal that aborts when that panel is closed or stops waiting.
 */
export const safe =
  <I, O>(fn: (input: I, panelId: string | null, signal?: AbortSignal) => Promise<O> | O) =>
  async (input: I, ctx?: RequestContext): Promise<O> => {
    const panelId = ctx?.panel?.id ?? null
    try {
      return await fn((input ?? {}) as I, panelId, ctx?.signal)
    } catch (err) {
      throw toPanelError(err)
    }
  }

/** The last n lines of text (surrounding blank space dropped). */
export const lastLines = (text: string, n: number): string =>
  text.trim().split('\n').slice(-n).join('\n')
