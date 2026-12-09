// The languages the highlighter knows, picked by file name. A language is built the first time a
// file of that kind is shown.
import {
  c,
  cpp,
  csharp,
  css,
  go,
  java,
  javascript,
  json,
  kotlin,
  plain,
  python,
  rust,
  shell,
  yaml,
} from './syntax.grammars.ts'
import { createMarkupScanner, scanMarkdown } from './syntax.markup.ts'
import type { Language } from './syntax.types.ts'

const markdown = (): Language => ({ ...plain(), name: 'markdown', scan: scanMarkdown })

const markup = (): Language => ({
  ...plain(),
  name: 'markup',
  // The script of a Vue or Svelte file is as often TypeScript as JavaScript; the superset colours both.
  scan: createMarkupScanner((tag) => languageNamed(tag === 'script' ? 'typescript' : 'css')),
})

const BUILDERS: Record<string, () => Language> = {
  javascript: () => javascript(false, false),
  jsx: () => javascript(false, true),
  typescript: () => javascript(true, false),
  tsx: () => javascript(true, true),
  python,
  go,
  rust,
  java,
  kotlin,
  c,
  cpp,
  csharp,
  shell,
  css: () => css(false),
  scss: () => css(true),
  json,
  yaml,
  markdown,
  markup,
  plain,
}

const EXTENSIONS: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'scss',
  html: 'markup',
  htm: 'markup',
  xhtml: 'markup',
  xml: 'markup',
  svg: 'markup',
  xsl: 'markup',
  vue: 'markup',
  svelte: 'markup',
  py: 'python',
  pyw: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hh: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ksh: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
}

const FILE_NAMES: Record<string, string> = {
  dockerfile: 'shell',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.profile': 'shell',
  '.bash_profile': 'shell',
  '.env': 'shell',
}

const built = new Map<string, Language>()

const languageNamed = (name: string): Language => {
  let lang = built.get(name)
  if (!lang) {
    lang = (BUILDERS[name] ?? plain)()
    built.set(name, lang)
  }
  return lang
}

/** The language of a file by its name; anything unknown is plain text. */
export const languageFor = (path: string): Language => {
  const file = (path.split('/').pop() ?? '').toLowerCase()
  const dot = file.lastIndexOf('.')
  const name = FILE_NAMES[file] ?? (dot >= 0 ? EXTENSIONS[file.slice(dot + 1)] : undefined)
  return languageNamed(name ?? 'plain')
}
