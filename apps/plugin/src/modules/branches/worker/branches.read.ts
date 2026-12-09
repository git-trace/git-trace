// Read-only git queries behind the branches request: refs, the HEAD position and the remotes.
import type { Branches } from '#src/modules/branches/branches.types.ts'
import { runGit } from '../../../core/worker/git-runner.ts'
import { REF_FORMAT, parseRefs } from './branches.parse.ts'

const REF_ROOTS = ['refs/heads', 'refs/remotes', 'refs/tags']
const HEAD_PROBE = ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD']

export const remoteNames = async (repo: string): Promise<string[]> => {
  const listing = await runGit(repo, ['remote'])
  return listing.split('\n').filter(Boolean)
}

const listRefs = (repo: string): Promise<string> => {
  const format = `--format=${REF_FORMAT}`
  return runGit(repo, ['for-each-ref', format, ...REF_ROOTS])
}

/** Where HEAD points. A repository without commits exits 128 and yields an empty answer. */
const readHead = async (repo: string): Promise<Branches['head']> => {
  const answer = await runGit(repo, HEAD_PROBE, { okExitCodes: [0, 128] })
  const [sha, abbrev] = answer.trim().split('\n')
  const onBranch = Boolean(abbrev) && abbrev !== 'HEAD'
  const hasCommit = Boolean(sha) && /^[0-9a-f]{7,}$/.test(sha)
  return { branch: onBranch ? abbrev : null, sha: hasCommit ? sha : null }
}

export const branches = async (repo: string): Promise<Branches> => {
  const [refsOutput, head, configured] = await Promise.all([
    listRefs(repo),
    readHead(repo),
    remoteNames(repo).catch(() => null),
  ])
  const parsed = parseRefs(refsOutput, configured ?? [])
  // Without the remote list, fall back to the remotes the remote-tracking refs mention.
  const remotesList = configured ?? Array.from(new Set(parsed.remotes.map((r) => r.remote)))
  return { head, ...parsed, remotesList }
}
