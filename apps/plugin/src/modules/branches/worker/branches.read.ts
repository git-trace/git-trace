// Read-only queries for branches, remotes and tags.
import type { Branches } from '#src/modules/branches/branches.types.ts'
import { REF_FORMAT, parseRefs } from './branches.parse.ts'
import { runGit } from '../../../core/worker/git-runner.ts'

export const remoteNames = async (repo: string): Promise<string[]> =>
  (await runGit(repo, ['remote'])).split('\n').filter(Boolean)

export const branches = async (repo: string): Promise<Branches> => {
  const [refsOut, headOut, remotesOut] = await Promise.all([
    runGit(repo, [
      'for-each-ref',
      `--format=${REF_FORMAT}`,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]),
    runGit(repo, ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD'], { okExitCodes: [0, 128] }),
    remoteNames(repo).catch(() => null),
  ])
  const known = remotesOut ?? []
  const refs = parseRefs(refsOut, known)
  const [sha, abbrev] = headOut.trim().split('\n')
  return {
    head: {
      branch: abbrev && abbrev !== 'HEAD' ? abbrev : null,
      sha: sha && /^[0-9a-f]{7,}$/.test(sha) ? sha : null,
    },
    ...refs,
    remotesList: remotesOut ?? [...new Set(refs.remotes.map((r) => r.remote))],
  }
}
