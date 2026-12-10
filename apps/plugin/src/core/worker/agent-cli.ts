// Writes text with an AI coding agent the person already uses (Claude Code or Codex) through its CLI,
// so Git Trace needs no API key of its own. The prompt goes in on stdin, never as an argument, and the
// agent runs in an empty temporary folder with no tools and no hooks: it can only answer.
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { GitError } from './git-runner.ts'
import { lastLines } from './handler.utils.ts'

export type AgentName = 'claude' | 'codex'
/** The `commitMessageAi` setting: one agent, the first one installed, or none. */
export type AiChoice = AgentName | 'auto' | 'off'
export type AiText = { text: string; source: string }

const AGENTS: readonly AgentName[] = ['claude', 'codex']
const CHOICES: readonly AiChoice[] = ['auto', 'claude', 'codex', 'off']
const LABELS: Record<AgentName, string> = { claude: 'Claude Code', codex: 'Codex' }
const RUN_TIMEOUT_MS = 90_000
const SHELL_TIMEOUT_MS = 5_000
const MAX_OUTPUT = 1 << 20

/** A setting value as a choice; anything unknown means `auto`. */
export const toAiChoice = (value: unknown): AiChoice =>
  CHOICES.includes(value as AiChoice) ? (value as AiChoice) : 'auto'

/**
 * Where a CLI may be: the PATH first, then the folders its installers use, which an app started
 * from the desktop often lacks on its PATH.
 */
export const cliCandidates = (
  name: string,
  env: { PATH?: string; HOME?: string },
  platform: string,
): string[] => {
  const onWindows = platform === 'win32'
  const join = onWindows ? path.win32.join : path.posix.join
  const home = env.HOME ?? ''
  const extra =
    onWindows || !home ? [] : [join(home, '.local', 'bin'), join(home, '.claude', 'local')]
  const system = onWindows ? [] : ['/opt/homebrew/bin', '/usr/local/bin']
  const dirs = [...(env.PATH ?? '').split(onWindows ? ';' : ':'), ...extra, ...system]
  const names = onWindows ? [`${name}.exe`, `${name}.cmd`] : [name]
  return [...new Set(dirs.filter(Boolean).flatMap((dir) => names.map((n) => join(dir, n))))]
}

/**
 * Arguments that make the agent answer once. Claude Code uses its small fast model, no tools, no
 * hooks (settings.json in `dir`) and no saved session. Codex skips the person's config.toml, whose
 * model may not suit a commit message (or their account) and which loads their hooks; its login
 * still comes from CODEX_HOME. Its answer is written to answer.txt in `dir`.
 */
export const agentArgs = (name: AgentName, dir: string): string[] =>
  name === 'claude'
    ? [
        '-p',
        '--model',
        'haiku',
        '--tools',
        '',
        '--no-session-persistence',
        '--settings',
        path.join(dir, 'settings.json'),
      ]
    : [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--color',
        'never',
        '-c',
        'model_reasoning_effort=low',
        '-o',
        path.join(dir, 'answer.txt'),
        '-',
      ]

const found = new Map<AgentName, string>()

const isFile = (file: string): Promise<boolean> =>
  stat(file).then(
    (s) => s.isFile(),
    () => false,
  )

/** What the person's own shell finds: nvm and similar put their folders on the PATH only there. */
const askLoginShell = (name: AgentName): Promise<string | null> =>
  new Promise((done) => {
    const shell = process.env.SHELL || '/bin/sh'
    const opts = { timeout: SHELL_TIMEOUT_MS, windowsHide: true }
    execFile(shell, ['-ilc', `command -v ${name}`], opts, (_err, stdout) => {
      const lines = String(stdout ?? '')
        .split('\n')
        .map((l) => l.trim())
      done(lines.reverse().find((l) => l.startsWith('/')) ?? null)
    })
  })

const locate = async (name: AgentName): Promise<string | null> => {
  const known = found.get(name)
  if (known) return known
  for (const file of cliCandidates(name, process.env, process.platform)) {
    if (!(await isFile(file))) continue
    found.set(name, file)
    return file
  }
  const viaShell = process.platform === 'win32' ? null : await askLoginShell(name)
  if (viaShell) found.set(name, viaShell)
  return viaShell
}

type RunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean }

const run = (file: string, args: string[], input: string, cwd: string): Promise<RunResult> =>
  new Promise((resolve, reject) => {
    // An npm shim on Windows (.cmd) runs only through the shell, so every argument is quoted for it.
    const viaShell = /\.(cmd|bat)$/i.test(file)
    const quote = (s: string): string => `"${s}"`
    const proc = viaShell
      ? spawn(quote(file), args.map(quote), { cwd, shell: true, windowsHide: true })
      : spawn(file, args, { cwd, windowsHide: true })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill()
    }, RUN_TIMEOUT_MS)
    proc.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk
    })
    proc.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk
    })
    proc.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr, timedOut })
    })
    // The agent may exit before it has read the whole prompt; that EPIPE is reported by its exit.
    proc.stdin?.on('error', () => {})
    proc.stdin?.end(input, 'utf8')
  })

const askAgent = async (name: AgentName, file: string, prompt: string): Promise<string> => {
  const label = LABELS[name]
  const dir = mkdtempSync(path.join(tmpdir(), 'git-trace-ai-'))
  try {
    await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ disableAllHooks: true }))
    const res = await run(file, agentArgs(name, dir), prompt, dir)
    if (res.timedOut)
      throw new GitError(`${label} took longer than ${RUN_TIMEOUT_MS / 1000}s`, {
        code: 'ai_timeout',
      })
    if (res.code !== 0) {
      const said = lastLines(res.stderr || res.stdout, 2) || `exit code ${res.code}`
      throw new GitError(`${label} failed: ${said}`, { code: 'ai_failed' })
    }
    if (name === 'claude') return res.stdout
    return await readFile(path.join(dir, 'answer.txt'), 'utf8').catch(() => res.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Asks the chosen agent, or with `auto` the first one installed (Claude Code, then Codex). */
export const writeWithAgentCli = async (prompt: string, choice: AiChoice): Promise<AiText> => {
  if (choice === 'off')
    throw new GitError('AI commit messages are turned off in the settings', { code: 'ai_off' })
  const names = choice === 'auto' ? AGENTS : [choice]
  for (const name of names) {
    const file = await locate(name)
    if (file) return { text: await askAgent(name, file, prompt), source: LABELS[name] }
  }
  const wanted = names.map((n) => LABELS[n]).join(' or ')
  throw new GitError(
    `${wanted} was not found. Install it and sign in, or pick another in the settings.`,
    {
      code: 'ai_missing',
    },
  )
}
