// Minimal typings for the Node built-ins the worker uses: the plugin ships without @types/node.
declare const process: {
  platform: string
  env: Record<string, string | undefined>
  resourcesPath?: string
  /** Signals a process (0 only asks for it), or with -pid its group; throws when there is none. */
  kill(pid: number, signal?: 'SIGTERM' | 'SIGKILL' | 0): void
}

interface Buffer extends Uint8Array {
  toString(encoding?: 'utf8' | 'base64'): string
  subarray(start?: number, end?: number): Buffer
  equals(other: Uint8Array): boolean
}
declare const Buffer: {
  concat(list: readonly Uint8Array[]): Buffer
  from(data: string, encoding?: 'utf8'): Buffer
  from(bytes: number[]): Buffer
  byteLength(text: string, encoding?: 'utf8'): number
}

declare module 'node:child_process' {
  type Stream = {
    on(event: 'data', cb: (chunk: Buffer) => void): void
    on(event: 'error', cb: (err: Error) => void): void
    end(data?: string, encoding?: 'utf8'): void
  }
  export type ChildProcess = {
    stdout: Stream | null
    stderr: Stream | null
    stdin: Stream | null
    pid?: number
    /** Set once the process itself has ended, also while something it started holds its output. */
    exitCode: number | null
    kill(): void
    on(event: 'error', cb: (err: Error) => void): void
    on(event: 'close', cb: (code: number | null) => void): void
  }
  export function spawn(
    file: string,
    args: string[],
    options: {
      cwd?: string
      env?: Record<string, string | undefined>
      windowsHide?: boolean
      detached?: boolean
      stdio?: string[]
      shell?: boolean
    },
  ): ChildProcess
  export function execFile(
    file: string,
    args: string[],
    options: { timeout?: number; windowsHide?: boolean },
    cb: (err: Error | null, stdout: string) => void,
  ): void
  export function execFileSync(
    file: string,
    args: string[],
    options?: { cwd?: string; encoding?: 'utf8'; input?: string; stdio?: string[] },
  ): string
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function mkdtempSync(prefix: string): string
  export function writeFileSync(path: string, data: string | Uint8Array): void
  export function chmodSync(path: string, mode: number): void
  export function rmSync(path: string, options: { recursive?: boolean; force?: boolean }): void
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
}

declare module 'node:fs/promises' {
  type Stats = { isDirectory(): boolean; isFile(): boolean; mtimeMs: number; size: number }
  export function stat(path: string): Promise<Stats>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function readFile(path: string): Promise<Buffer>
  export function writeFile(path: string, data: string): Promise<void>
  export function appendFile(path: string, data: string): Promise<void>
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
  export function readdir(path: string): Promise<string[]>
  export function unlink(path: string): Promise<void>
}

declare module 'node:crypto' {
  export function createHash(algorithm: 'sha256'): {
    update(data: string, encoding: 'utf8'): { digest(encoding: 'hex'): string }
  }
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string
}

declare module 'node:path' {
  type PathApi = {
    join(...parts: string[]): string
    resolve(...parts: string[]): string
    dirname(p: string): string
    basename(p: string): string
    isAbsolute(p: string): boolean
  }
  const path: PathApi & { posix: PathApi; win32: PathApi }
  export default path
  export const join: PathApi['join']
  export const isAbsolute: PathApi['isAbsolute']
  export const posix: PathApi
}
