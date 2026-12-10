// The prompt that asks for a commit message and the cleanup of the answer. Pure, so it is tested
// without git or an agent.

/** Enough of a diff to describe it; the stat before it still lists every file. */
export const MAX_DIFF_CHARS = 24_000

export type CommitPromptInput = { subjects: string[]; stat: string; diff: string }

export const buildCommitPrompt = ({ subjects, stat, diff }: CommitPromptInput): string => {
  const cut = diff.length > MAX_DIFF_CHARS
  const shown = cut ? `${diff.slice(0, MAX_DIFF_CHARS)}\n[the rest of the diff is left out]` : diff
  return [
    'Write a git commit message for the change below.',
    'Match the style of the recent commit subjects: their language, prefixes such as "feat(scope):", casing and length.',
    'The subject line is at most 72 characters, in the imperative mood. Add a body after an empty line only when the change needs explaining; say why rather than what, wrapped at 72 columns.',
    'Reply with the commit message only: no code fences, no quotes, no comments.',
    '',
    'Recent commit subjects:',
    subjects.length ? subjects.join('\n') : '(none: this is the first commit)',
    '',
    'Files changed:',
    stat.trimEnd(),
    '',
    'Diff:',
    shown.trimEnd(),
  ].join('\n')
}

const FENCED = /^```[\w-]*\n([\s\S]*?)\n```$/
const LABEL = /^(?:commit message|message)\s*:\s*/i
const QUOTED = /^(["'`])[\s\S]*\1$/

/** The message alone: no code fence, label or wrapping quotes, no trailing spaces or extra blank lines. */
export const cleanCommitMessage = (answer: string): string => {
  let text = answer.trim()
  text = (FENCED.exec(text)?.[1] ?? text).trim()
  text = text.replace(LABEL, '')
  if (QUOTED.test(text)) text = text.slice(1, -1).trim()
  const lines = text.split('\n').map((line) => line.trimEnd())
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
