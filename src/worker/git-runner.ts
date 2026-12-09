// Runs git for the worker: where a repository lives (native or inside WSL) and how to start git there.
import { spawn } from 'node:child_process'
import { isAbsolute, join, posix } from 'node:path'

type RepoLocation = { kind: 'wsl'; distro: string; path: string } | { kind: 'native'; path: string }

const WSL_UNC = /^[\\/]{2}wsl(?:\.localhost|\$)[\\/]([^\\/]+)([\\/].*)?$/i

/**
 * Orca on Windows names WSL workspaces by UNC path (\\wsl.localhost\Distro\repo). Windows git on such
 * a path is slow and trips "dubious ownership", so those repositories run git inside the distro.
 */
export const parseRepoPath = (p: string): RepoLocation => {
  const m = WSL_UNC.exec(p)
  if (!m) return { kind: 'native', path: p }
  const rest = (m[2] || '/').replace(/\\/g, '/')
  return { kind: 'wsl', distro: m[1], path: rest.length > 1 ? rest.replace(/\/+$/, '') : '/' }
}

/** A path git printed, as this host can open it (inside WSL, /var/x is \\wsl.localhost\Distro\var\x). */
export const hostPath = (
  repo: string,
  gitPath: string,
  platform: string = process.platform,
): string => {
  const loc = parseRepoPath(repo)
  if (loc.kind === 'wsl' && platform === 'win32') {
    const prefix = /^[\\/]{2}wsl(?:\.localhost|\$)[\\/][^\\/]+/i.exec(repo)?.[0] ?? ''
    const abs = gitPath.startsWith('/') ? gitPath : posix.join(loc.path, gitPath)
    return prefix + abs.replace(/\//g, '\\')
  }
  return isAbsolute(gitPath) ? gitPath : join(repo, gitPath)
}

export type GitCommand = {
  file: string
  args: string[]
  cwd: string | undefined
  env: Record<string, string>
}

/**
 * The process to start. GIT_LITERAL_PATHSPECS makes ":foo" or "*.txt" name exactly that file; it is
 * off only for commands given no paths that use pathspec magic themselves (`stash push -u`).
 * GIT_EDITOR=true: nothing may open an editor here.
 */
export const buildCommand = (
  repo: string,
  args: string[],
  platform: string = process.platform,
  literalPathspecs = true,
): GitCommand => {
  const loc = parseRepoPath(repo)
  const gitArgs = [
    '-c',
    'core.quotepath=off',
    '-c',
    'color.ui=never',
    '-c',
    'core.pager=cat',
    ...args,
  ]
  const env: Record<string, string> = {
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    ...(literalPathspecs ? { GIT_LITERAL_PATHSPECS: '1' } : {}),
    GIT_EDITOR: 'true',
    LC_ALL: 'C.UTF-8',
  }
  if (loc.kind === 'wsl' && platform === 'win32') {
    // --exec skips the login shell; `env` carries variables across the Windows/Linux boundary.
    const envArgs = Object.entries(env).map(([k, v]) => `${k}=${v}`)
    return {
      file: 'wsl.exe',
      args: ['-d', loc.distro, '--cd', loc.path, '--exec', 'env', ...envArgs, 'git', ...gitArgs],
      cwd: undefined,
      env: {},
    }
  }
  return { file: 'git', args: gitArgs, cwd: loc.path, env }
}

export class GitError extends Error {
  code: string
  stderr: string
  exitCode: number | null
  constructor(
    message: string,
    info: { stderr?: string; exitCode?: number | null; code?: string } = {},
  ) {
    super(message)
    this.code = info.code ?? 'git_failed'
    this.stderr = info.stderr ?? ''
    this.exitCode = info.exitCode ?? null
  }
}

export type RunOptions = {
  input?: string
  timeoutMs?: number
  okExitCodes?: number[]
  maxBytes?: number
  literalPathspecs?: boolean
}

/** Runs git and resolves with raw stdout. Output past `maxBytes` is cut and still resolves. */
export const runGitBuffer = (
  repo: string,
  args: string[],
  opts: RunOptions = {},
): Promise<Buffer> => {
  const {
    input,
    timeoutMs = 60_000,
    okExitCodes = [0],
    maxBytes = 64 * 1024 * 1024,
    literalPathspecs = true,
  } = opts
  const cmd = buildCommand(repo, args, process.platform, literalPathspecs)
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd.file, cmd.args, {
        cwd: cmd.cwd,
        env: { ...process.env, ...cmd.env },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (err) {
      reject(new GitError(`Could not start git: ${(err as Error)?.message ?? err}`))
      return
    }
    const out: Buffer[] = []
    const errOut: Buffer[] = []
    let size = 0
    let truncated = false
    const timer = setTimeout(() => {
      child.kill()
      reject(new GitError(`git ${args[0]} timed out after ${Math.round(timeoutMs / 1000)} s`))
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => {
      if (truncated) return
      size += chunk.length
      if (size > maxBytes) {
        truncated = true
        out.push(chunk.subarray(0, chunk.length - (size - maxBytes)))
        child.kill()
        return
      }
      out.push(chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => errOut.push(chunk))
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(new GitError(`Could not run git: ${err.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const raw = Buffer.concat(out)
      if (truncated || okExitCodes.includes(code ?? -1)) return resolve(raw)
      const stderr = Buffer.concat(errOut).toString('utf8').trim()
      reject(
        new GitError(
          stderr || raw.toString('utf8').trim() || `git ${args[0]} exited with code ${code}`,
          { stderr, exitCode: code },
        ),
      )
    })
    // git may exit before reading all of its input: ignore EPIPE.
    child.stdin?.on('error', () => undefined)
    if (input !== undefined) child.stdin?.end(input, 'utf8')
    else child.stdin?.end()
  })
}

/** Runs git and resolves with stdout as UTF-8 text. */
export const runGit = async (
  repo: string,
  args: string[],
  opts: RunOptions = {},
): Promise<string> => (await runGitBuffer(repo, args, opts)).toString('utf8')

/** Reads one git config value, '' when unset. */
export const gitConfig = async (repo: string, key: string): Promise<string> =>
  (await runGit(repo, ['config', '--get', key], { okExitCodes: [0, 1] })).trim()

/** Runs fn over items with at most `limit` in flight (each git call is a process, a wsl.exe on WSL). */
export const mapLimit = async <T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> => {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}
