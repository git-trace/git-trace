// Writes a commit message for what a commit would take: the staged changes, or every tracked change
// when nothing is staged (what Commit then offers to commit). Recent subjects set the style.
import type { CommitSuggestion } from '#src/modules/changes/changes.types.ts'
import type { AiChoice } from '../../../core/worker/agent-cli.ts'
import { writeWithAi } from '../../../core/worker/ai-text.ts'
import { GitError, runGit } from '../../../core/worker/git-runner.ts'
import { buildCommitPrompt, cleanCommitMessage } from './commit-message.utils.ts'

const DIFF_ARGS = ['--no-color', '--no-ext-diff', '--find-renames']
const SUBJECTS = 12

const diffOf = async (repo: string, against: string): Promise<{ stat: string; diff: string }> => {
  const [stat, diff] = await Promise.all([
    runGit(repo, ['diff', against, '--stat', ...DIFF_ARGS]),
    runGit(repo, ['diff', against, ...DIFF_ARGS]),
  ])
  return { stat, diff }
}

const readChange = async (repo: string): Promise<{ stat: string; diff: string }> => {
  const staged = await diffOf(repo, '--cached')
  if (staged.diff.trim()) return staged
  // A repository without commits has no HEAD to compare with, and nothing to commit all of.
  return diffOf(repo, 'HEAD').catch(() => staged)
}

export const suggestCommitMessage = async (
  repo: string,
  choice: AiChoice,
): Promise<CommitSuggestion> => {
  const [change, log] = await Promise.all([
    readChange(repo),
    runGit(repo, ['log', '-n', String(SUBJECTS), '--format=%s']).catch(() => ''),
  ])
  if (!change.diff.trim())
    throw new GitError('There is nothing to describe: change or stage a file first', {
      code: 'nothing_to_commit',
    })
  const subjects = log.split('\n').filter(Boolean)
  const { text, source } = await writeWithAi(buildCommitPrompt({ ...change, subjects }), choice)
  const message = cleanCommitMessage(text)
  if (!message) throw new GitError(`${source} gave an empty answer`, { code: 'ai_failed' })
  return { message, source }
}
