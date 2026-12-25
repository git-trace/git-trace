// Runs the git commands that change something, to their end and however long that takes. A write that is
// cut short leaves its work where nobody looks for it: the changes a pull had put aside, a commit whose
// hook was not done. So nothing here ends one, and one goes on when the worker itself is gone (the host
// quits, the plugin is reloaded): it runs in a session of its own and prints into files, because git and
// its hooks would be ended by printing into a pipe that nobody reads any more.
import { type ChildProcess, spawn } from 'node:child_process'
import { type FileHandle, mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GitError, type RunOptions, buildCommand, gitFailure, parseRepoPath } from './git-runner.ts'

export type WriteOptions = Pick<
  RunOptions,
  'input' | 'okExitCodes' | 'literalPathspecs' | 'env'
> & {
  /** Nobody asked for it (the background fetch), so it is not what `stopHint` is about. */
  background?: boolean
}

/** Of what git and its hooks print, only this much of the end is read. */
const OUTPUT_BYTES = 1024 * 1024

/** The ids of the processes at work in each repository. The one the person waits for comes last. */
const atWork = new Map<string, number[]>()

const track = (repo: string, pid: number, background: boolean): (() => void) => {
  const others = atWork.get(repo) ?? []
  atWork.set(repo, background ? [pid, ...others] : [...others, pid])
  return () => {
    const left = (atWork.get(repo) ?? []).filter((other) => other !== pid)
    if (left.length > 0) atWork.set(repo, left)
    else atWork.delete(repo)
  }
}

/** How to stop process `pid`, at work in `repo`, from a terminal, the way Ctrl+C would. */
export const stopText = (repo: string, pid: number, platform: string): string => {
  if (platform !== 'win32') return `To stop it, run in a terminal: kill -INT -${pid}`
  const place = parseRepoPath(repo)
  return place.kind === 'wsl'
    ? `To stop it, end its git process in a terminal of ${place.distro}.`
    : `To stop it, run in a terminal: taskkill /T /F /PID ${pid}`
}

/** How to stop the write at work in `repo` from a terminal; '' when there is none. */
export const stopHint = (repo: string): string => {
  const pid = atWork.get(repo)?.at(-1)
  return pid === undefined ? '' : stopText(repo, pid, process.platform)
}

type Streams = { input: FileHandle | null; stdout: FileHandle; stderr: FileHandle }

/**
 * The files a command reads and prints into. Their names are gone as soon as they are open, so nothing
 * stays behind, whoever ends first. They are opened to append: a hook that empties one
 * (`echo x > /dev/stderr`) leaves no gap in it.
 */
const openStreams = async (input: string | undefined): Promise<Streams> => {
  const dir = await mkdtemp(join(tmpdir(), 'git-trace-'))
  try {
    const source = join(dir, 'in')
    if (input !== undefined) await writeFile(source, input)
    return {
      input: input === undefined ? null : await open(source, 'r'),
      stdout: await open(join(dir, 'out'), 'a+'),
      stderr: await open(join(dir, 'err'), 'a+'),
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

const readEnd = async (file: FileHandle): Promise<string> => {
  const { size } = await file.stat()
  const length = Math.min(size, OUTPUT_BYTES)
  const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, size - length)
  return buffer.subarray(0, bytesRead).toString('utf8')
}

type Ended = { code: number | null; signal: string | null }

const ended = (proc: ChildProcess): Promise<Ended> =>
  new Promise((resolve, reject) => {
    proc.on('error', reject)
    proc.on('close', (code, signal) => resolve({ code, signal }))
  })

/** Runs git, however long it takes, and resolves with what it printed. */
export const writeGit = async (
  repo: string,
  args: string[],
  opts: WriteOptions = {},
): Promise<string> => {
  const { file, ...launch } = buildCommand(
    repo,
    args,
    process.platform,
    opts.literalPathspecs ?? true,
    opts.env,
  )
  const streams = await openStreams(opts.input).catch((err: Error) => {
    throw new GitError(`Could not start git: ${err.message}`)
  })
  const { input, stdout, stderr } = streams
  try {
    const proc = spawn(file, launch.args, {
      cwd: launch.cwd,
      env: { ...process.env, ...launch.env },
      windowsHide: true,
      // A session without a terminal: a hook or ssh that wants to ask something fails instead of waiting.
      // Not on Windows, where it would take the hidden console away and every hook opened a window.
      detached: process.platform !== 'win32',
      stdio: [input?.fd ?? 'ignore', stdout.fd, stderr.fd],
    })
    const untrack = proc.pid ? track(repo, proc.pid, opts.background ?? false) : () => undefined
    const { code, signal } = await ended(proc)
      .catch((err: Error) => {
        throw new GitError(`Could not run git: ${err.message}`)
      })
      .finally(untrack)
    const printed = { stdout: await readEnd(stdout), stderr: await readEnd(stderr) }
    if ((opts.okExitCodes ?? [0]).includes(code ?? -1)) return printed.stdout
    if (signal) printed.stderr = `git was stopped (${signal})\n${printed.stderr}`
    throw gitFailure(args, printed, code)
  } finally {
    await Promise.all([input, stdout, stderr].map((stream) => stream?.close()))
  }
}
