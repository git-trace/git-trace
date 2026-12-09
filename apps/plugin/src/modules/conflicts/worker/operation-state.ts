// Which multi-step git operation (merge, rebase, am, cherry-pick, revert) is currently stopped in a
// repository. Read from git's state files when the host can see them, through git alone otherwise.
import { stat } from 'node:fs/promises'
import type { Operation } from '#src/core/shared/git.types.ts'
import { hostPath } from '../../../core/worker/git-runner.ts'
import { gitText } from './git-text.ts'

/** What was found about the state files of a stopped operation. */
export type OperationFacts = {
  merge: boolean
  rebaseMerge: boolean
  rebaseApply: boolean
  applying: boolean
  cherryPick: boolean
  revert: boolean
}

/**
 * Picks the operation from the facts. The am flavour of "rebase-apply" is told apart by its
 * "applying" marker; a merge wins over everything because it can be started during the others.
 */
export const classifyOperation = (f: OperationFacts): Operation | null => {
  if (f.merge) return 'merge'
  if (f.rebaseApply && f.applying) return 'am'
  if (f.rebaseMerge || f.rebaseApply) return 'rebase'
  if (f.cherryPick) return 'cherry-pick'
  if (f.revert) return 'revert'
  return null
}

type FactName = keyof OperationFacts

/** Where each fact lives under the git dir. HEAD is not a fact: it only proves the dir is visible. */
const ENTRY_OF: Record<FactName, string> = {
  merge: 'MERGE_HEAD',
  rebaseMerge: 'rebase-merge',
  rebaseApply: 'rebase-apply',
  applying: 'rebase-apply/applying',
  cherryPick: 'CHERRY_PICK_HEAD',
  revert: 'REVERT_HEAD',
}
const FACT_NAMES = Object.keys(ENTRY_OF) as FactName[]

const toFacts = (found: Map<FactName, boolean>): OperationFacts => ({
  merge: found.get('merge') ?? false,
  rebaseMerge: found.get('rebaseMerge') ?? false,
  rebaseApply: found.get('rebaseApply') ?? false,
  applying: found.get('applying') ?? false,
  cherryPick: found.get('cherryPick') ?? false,
  revert: found.get('revert') ?? false,
})

/** One git call resolves every location, then the host probes the files itself. */
const factsFromFiles = async (repo: string): Promise<OperationFacts | null> => {
  const wanted = ['HEAD', ...FACT_NAMES.map((n) => ENTRY_OF[n])]
  const reply = await gitText(repo, ['rev-parse', ...wanted.flatMap((w) => ['--git-path', w])])
  const where = reply.split('\n').filter(Boolean)
  if (where.length !== wanted.length) return null
  const exists = await Promise.all(
    where.map((loc) =>
      stat(hostPath(repo, loc)).then(
        () => true,
        () => false,
      ),
    ),
  )
  // No HEAD on the host side means it cannot see the git dir at all (WSL, remote): ask git instead.
  if (!exists[0]) return null
  return toFacts(new Map(FACT_NAMES.map((name, k) => [name, exists[k + 1]])))
}

const refResolves = async (repo: string, ref: string): Promise<boolean> => {
  try {
    return (
      (await gitText(repo, ['rev-parse', '-q', '--verify', ref], { okExitCodes: [0, 1, 128] })) !==
      ''
    )
  } catch {
    return false
  }
}

const gitPathOf = (repo: string, entry: string): Promise<string> =>
  gitText(repo, ['rev-parse', '--git-path', entry])

/** git keeps REBASE_HEAD after a rebase ends, so only the existence of the folder proves one runs. */
const folderExists = async (repo: string, entry: string): Promise<boolean> => {
  try {
    await gitText(repo, ['-C', await gitPathOf(repo, entry), 'version'])
    return true
  } catch {
    return false
  }
}

const fileExists = async (repo: string, entry: string): Promise<boolean> => {
  try {
    await gitText(repo, ['hash-object', '--', await gitPathOf(repo, entry)])
    return true
  } catch {
    return false
  }
}

const PROBES: Record<FactName, (repo: string) => Promise<boolean>> = {
  merge: (repo) => refResolves(repo, ENTRY_OF.merge),
  rebaseMerge: (repo) => folderExists(repo, ENTRY_OF.rebaseMerge),
  rebaseApply: (repo) => folderExists(repo, ENTRY_OF.rebaseApply),
  applying: (repo) => fileExists(repo, ENTRY_OF.applying),
  cherryPick: (repo) => refResolves(repo, ENTRY_OF.cherryPick),
  revert: (repo) => refResolves(repo, ENTRY_OF.revert),
}

const factsFromGit = async (repo: string): Promise<OperationFacts> => {
  const answers = await Promise.all(FACT_NAMES.map((name) => PROBES[name](repo)))
  return toFacts(new Map(FACT_NAMES.map((name, k) => [name, answers[k]])))
}

export const operationInProgress = async (repo: string): Promise<Operation | null> => {
  const viaFiles = await factsFromFiles(repo).catch(() => null)
  return classifyOperation(viaFiles ?? (await factsFromGit(repo)))
}
