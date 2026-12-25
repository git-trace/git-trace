// Starting git for the worker: where a repository lives (plain folder or inside WSL), the command line
// and environment used there, and the helpers that run it and collect its output.
import { spawn, type ChildProcess } from 'node:child_process'
import { isAbsolute, join, posix } from 'node:path'
import { ownGroup, stopTree } from './stop-process.ts'

type RepoLocation = { kind: 'wsl'; distro: string; path: string } | { kind: 'native'; path: string }

// Groups: 1 = the share prefix (\\wsl.localhost\Distro), 2 = the distro name, 3 = the path inside it.
const WSL_SHARE = /^([\\/]{2}wsl(?:\.localhost|\$)[\\/]([^\\/]+))(.*)$/i

type WslParts = { unc: string; distro: string; dir: string }

const splitWslShare = (repo: string): WslParts | null => {
  const hit = WSL_SHARE.exec(repo)
  if (!hit) return null
  const inside = hit[3].replaceAll('\\', '/').replace(/\/+$/, '')
  return { unc: hit[1], distro: hit[2], dir: inside || '/' }
}

/**
 * Orca on Windows names a WSL workspace by its UNC share. Windows git on such a share is slow and
 * refuses it as "dubious ownership", so these repositories run git inside the distro instead.
 */
export const parseRepoPath = (p: string): RepoLocation => {
  const wsl = splitWslShare(p)
  return wsl ? { kind: 'wsl', distro: wsl.distro, path: wsl.dir } : { kind: 'native', path: p }
}

/** A path printed by git, turned into one this host can open (/var/x in WSL becomes a UNC path). */
export const hostPath = (
  repo: string,
  gitPath: string,
  platform: string = process.platform,
): string => {
  const wsl = platform === 'win32' ? splitWslShare(repo) : null
  if (wsl) {
    const absolute = gitPath.startsWith('/') ? gitPath : posix.join(wsl.dir, gitPath)
    return wsl.unc + absolute.replaceAll('/', '\\')
  }
  if (isAbsolute(gitPath)) return gitPath
  return join(repo, gitPath)
}

const DEFAULT_TIMEOUT_MS = 60_000

/** After its limit in the distro, git has this long before it is ended by force. */
const WSL_KILL_AFTER_S = 3
/** How much later than that limit the wait for wsl.exe is given up. */
const WSL_MARGIN_MS = 5000
/** What `timeout` exits with when the limit was reached: 124, or 128 + SIGKILL. */
const WSL_TIMED_OUT = [124, 137]

export type GitCommand = {
  file: string
  args: string[]
  cwd: string | undefined
  env: Record<string, string>
}

// Settings given to every git call so that its output is plain text a parser can rely on.
const OUTPUT_SETTINGS = ['core.quotepath=off', 'color.ui=never', 'core.pager=cat']

/**
 * The process to start for one git call. Pathspecs are literal (":foo" and "*.txt" name those files)
 * except for the few commands that need pathspec magic themselves, such as `stash push -u`. Nothing
 * may prompt or open an editor: this runs without a terminal.
 */
export const buildCommand = (
  repo: string,
  args: string[],
  platform: string = process.platform,
  literalPathspecs = true,
  extraEnv: Record<string, string> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): GitCommand => {
  const location = parseRepoPath(repo)
  const gitArgs = [...OUTPUT_SETTINGS.flatMap((setting) => ['-c', setting]), ...args]
  const pairs: [string, string][] = [
    ['GIT_TERMINAL_PROMPT', '0'],
    ['GIT_OPTIONAL_LOCKS', '0'],
    ['GIT_EDITOR', 'true'],
    ['LC_ALL', 'C.UTF-8'],
  ]
  if (literalPathspecs) pairs.push(['GIT_LITERAL_PATHSPECS', '1'])
  pairs.push(...Object.entries(extraEnv))
  const env = Object.fromEntries(pairs)

  if (location.kind === 'native' || platform !== 'win32') {
    return { file: 'git', args: gitArgs, cwd: location.path, env }
  }
  // Through wsl.exe the Windows environment does not reach git, so `env` sets it on the Linux side.
  // --exec avoids the login shell. The limit is kept there too, by `timeout`, which ends git with all
  // it started: ending wsl.exe on Windows leaves the processes in the distro running.
  const target = ['-d', location.distro, '--cd', location.path]
  const viaEnv = ['--exec', 'env', ...pairs.map(([name, value]) => `${name}=${value}`)]
  const limit = ['timeout', '-k', `${WSL_KILL_AFTER_S}`, `${Math.ceil(timeoutMs / 1000)}`]
  return {
    file: 'wsl.exe',
    args: [...target, ...viaEnv, ...limit, 'git', ...gitArgs],
    cwd: undefined,
    env: {},
  }
}

type GitErrorInfo = { stderr?: string; exitCode?: number | null; code?: string }

/** A failed git call; `code` is stable for the panel, `stderr` and `exitCode` are what git reported. */
class GitError extends Error {
  readonly code: string
  readonly stderr: string
  readonly exitCode: number | null

  constructor(message: string, info: GitErrorInfo = {}) {
    super(message)
    const { code = 'git_failed', stderr = '', exitCode = null } = info
    this.code = code
    this.stderr = stderr
    this.exitCode = exitCode
  }
}

export { GitError }

/** The code of the error of a command that was stopped because it ran out of time. */
export const TIMED_OUT = 'git_timeout'

export type RunOptions = {
  input?: string
  timeoutMs?: number
  okExitCodes?: number[]
  maxBytes?: number
  literalPathspecs?: boolean
  /** Variables for this call only, set where git runs (inside the distro for WSL). */
  env?: Record<string, string>
}

/**
 * For writes that may run long. A little under the two minutes a panel waits at most, with room for
 * stopping git (`stopTree`): the answer comes once git has ended, so nothing goes on behind a "failed".
 * What git, or a server it reached, had done by then stays done.
 */
const LONG_WRITE = { timeoutMs: 110_000 }

/** Commands that make commits: the project's hooks run inside them and may lint or test for a while. */
export const WITH_HOOKS = LONG_WRITE

/** Commands that reach a remote. */
export const NETWORK = LONG_WRITE

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024

/** Runs git and resolves with raw stdout. Output past `maxBytes` is cut off and still resolves. */
export const runGitBuffer = (
  repo: string,
  args: string[],
  opts: RunOptions = {},
): Promise<Buffer> => {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const accepted = opts.okExitCodes ?? [0]
  const cap = opts.maxBytes ?? DEFAULT_MAX_BYTES
  const launch = buildCommand(
    repo,
    args,
    process.platform,
    opts.literalPathspecs ?? true,
    opts.env,
    timeoutMs,
  )
  const inWsl = launch.file === 'wsl.exe'
  const verb = args.find((arg, i) => !arg.startsWith('-') && args[i - 1] !== '-c')

  return new Promise<Buffer>((resolve, reject) => {
    let settled = false
    const finish = (outcome: () => void): void => {
      if (settled) return
      settled = true
      outcome()
    }

    let proc: ChildProcess
    try {
      const spawnOptions = {
        cwd: launch.cwd,
        env: { ...process.env, ...launch.env },
        windowsHide: true,
        ...ownGroup(),
        stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'],
      }
      proc = spawn(launch.file, launch.args, spawnOptions)
    } catch (err) {
      reject(new GitError(`Could not start git: ${(err as Error)?.message ?? err}`))
      return
    }

    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let held = 0
    let clipped = false

    let outOfTime = false
    let markClosed = (): void => undefined
    const closed = new Promise<void>((done) => (markClosed = done))

    const settle = (code: number | null): void => {
      clearTimeout(clock)
      if (inWsl && WSL_TIMED_OUT.includes(code ?? -1)) outOfTime = true
      const stdout = Buffer.concat(stdoutChunks)
      // A command that was being stopped may have finished first. Its other accepted exit codes prove
      // nothing then: they may come from the stop.
      if (clipped || (outOfTime ? code === 0 : accepted.includes(code ?? -1))) {
        finish(() => resolve(stdout))
        return
      }
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim()
      const late = outOfTime && `git ${verb} timed out after ${Math.round(timeoutMs / 1000)} s`
      const printed = stderr || stdout.toString('utf8').trim()
      const message = late || printed || `git ${verb} exited with code ${code}`
      const info = { stderr, exitCode: code, ...(late ? { code: TIMED_OUT } : {}) }
      finish(() => reject(new GitError(message, info)))
    }

    const clock = setTimeout(
      () => {
        // git is done, and only a job that a hook left in the background keeps the output open.
        if (typeof proc.exitCode === 'number') return settle(proc.exitCode)
        outOfTime = true
        void stopTree(proc, closed).then(() => settle(null))
      },
      timeoutMs + (inWsl ? WSL_MARGIN_MS : 0),
    )

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (clipped) return
      const room = cap - held
      if (chunk.length > room) {
        clipped = true
        stdoutChunks.push(chunk.subarray(0, room))
        proc.kill()
        return
      }
      held += chunk.length
      stdoutChunks.push(chunk)
    })
    proc.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk))

    proc.on('error', (err) => {
      clearTimeout(clock)
      finish(() => reject(new GitError(`Could not run git: ${err.message}`)))
    })
    proc.on('close', (code) => {
      markClosed()
      settle(code)
    })

    // git can exit before it has read all of its input; that EPIPE is not an error here.
    proc.stdin?.on('error', () => undefined)
    if (opts.input === undefined) proc.stdin?.end()
    else proc.stdin?.end(opts.input, 'utf8')
  })
}

/** Runs git and resolves with stdout decoded as UTF-8. */
export const runGit = async (
  repo: string,
  args: string[],
  opts: RunOptions = {},
): Promise<string> => {
  const raw = await runGitBuffer(repo, args, opts)
  return raw.toString('utf8')
}

/** One git config value; '' when the key is not set (git exits 1 then). */
export const gitConfig = async (repo: string, key: string): Promise<string> => {
  const argv = ['config', '--get', key]
  // Exit code 1 means "no such key", which is an answer and not a failure.
  const value = await runGit(repo, argv, { okExitCodes: [0, 1] })
  return value.trim()
}

/**
 * Maps items through fn with at most `limit` calls in flight; results keep the order of the items.
 * Each git call is a process (a wsl.exe on WSL), so callers keep the number small.
 */
export const mapLimit = async <T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  const pending = items.keys()
  const lane = async (): Promise<void> => {
    for (const index of pending) results[index] = await fn(items[index])
  }
  const running: Promise<void>[] = []
  for (let n = 0; n < Math.min(limit, items.length); n++) running.push(lane())
  await Promise.all(running)
  return results
}
