// Helpers every request handler uses: the repository of a request, error shaping, and output trimming.
import { GitError } from './git-runner.ts'

export const repoOf = (input: unknown): string => {
  const repo = (input as { repo?: unknown } | undefined)?.repo
  if (typeof repo !== 'string' || !repo) throw new GitError('No repository selected')
  return repo
}

/** Failures reach the panel with a readable message and a stable code. */
export const safe =
  <I, O>(fn: (input: I, panelId: string | null) => Promise<O> | O) =>
  async (input: I, ctx?: { panel?: { id: string } }): Promise<O> => {
    try {
      return await fn((input ?? {}) as I, ctx?.panel?.id ?? null)
    } catch (err) {
      const e = new Error((err as Error)?.message ?? String(err)) as Error & { code: string }
      e.code = (err as { code?: string })?.code ?? 'action_failed'
      throw e
    }
  }

export const lastLines = (text: string, n: number): string =>
  text.trim().split('\n').slice(-n).join('\n')
