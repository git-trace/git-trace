// Which Git project a folder belongs to. Answers are remembered per path so that listing the
// workspaces does not wait on a git call it already made.
import { runGit } from '../../../core/worker/git-runner.ts'

export type ProjectInfo = {
  git: boolean
  project: string | null
  root: string | null
  main: boolean
}

export const NOT_A_REPO: ProjectInfo = { git: false, project: null, root: null, main: false }

/** A folder that is not Git is asked about again after this long, so a later `git init` is seen. */
const NON_GIT_RECHECK_MS = 60_000
const PROBE_TIMEOUT_MS = 15_000

const repoPaths = new Map<string, ProjectInfo>()
/** Non-Git folders: the moment their "not a repository" answer stops being trusted. */
const nonGitExpiry = new Map<string, number>()
const probes = new Map<string, Promise<ProjectInfo>>()

/**
 * Reads `git rev-parse --show-toplevel` followed by the absolute common dir (two lines).
 * The project root is the directory holding the shared `.git`, whichever worktree was asked.
 */
export const parseProjectProbe = (output: string): ProjectInfo => {
  const [top, commonDir] = output.trim().split('\n')
  const common = commonDir.replace(/\/+$/, '')
  const root = common.endsWith('/.git') ? common.slice(0, -'/.git'.length) : common
  const folder = root.slice(root.lastIndexOf('/') + 1) || root
  const project = folder.endsWith('.git') ? folder.slice(0, -'.git'.length) : folder
  return { git: true, project, root, main: top === root }
}

/** What is already known about a path, or undefined when git has to be asked. */
export const recallProject = (path: string): ProjectInfo | undefined => {
  const hit = repoPaths.get(path)
  if (hit) return hit
  const expiry = nonGitExpiry.get(path)
  return expiry !== undefined && expiry > Date.now() ? NOT_A_REPO : undefined
}

/** True when the path was once found not to be Git (even if that answer has since expired). */
export const wasRecordedNonGit = (path: string): boolean => nonGitExpiry.has(path)

const probe = async (path: string): Promise<ProjectInfo> => {
  let info: ProjectInfo
  try {
    const output = await runGit(
      path,
      ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'],
      { timeoutMs: PROBE_TIMEOUT_MS },
    )
    info = parseProjectProbe(output)
  } catch {
    info = NOT_A_REPO
  }
  if (info.git) repoPaths.set(path, info)
  else nonGitExpiry.set(path, Date.now() + NON_GIT_RECHECK_MS)
  probes.delete(path)
  return info
}

/** The project a folder belongs to; concurrent asks for one path share a single git call. */
export const projectOf = (path: string): Promise<ProjectInfo> => {
  const known = recallProject(path)
  if (known) return Promise.resolve(known)
  let running = probes.get(path)
  if (!running) {
    running = probe(path)
    probes.set(path, running)
  }
  return running
}
