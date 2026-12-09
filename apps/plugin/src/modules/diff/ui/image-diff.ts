// A binary image change shows both versions side by side instead of "Binary files differ".
import type { DiffQuery, DiffResult, ImageSource } from '#src/modules/diff/diff.types.ts'
import { diffMessage, showDiff } from './diff.view.ts'
import { esc, formatSize } from '../../../core/ui/format.utils.ts'
import { request } from '../../../core/ui/request.service.ts'

type Side = { path: string; source: ImageSource } | null
type Loaded = { url: string | null; size: number } | null

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i
const BINARY = /^Binary files .* differ$/m

/** Which two versions a diff compares; null where the file does not exist. */
export const imageSides = (q: DiffQuery, diff: string): [Side, Side] => {
  const path = q.path ?? ''
  const before = q.oldPath ?? path
  const added = /^Binary files \/dev\/null and /m.test(diff)
  const deleted = / and \/dev\/null differ$/m.test(diff)
  let sides: [Side, Side]
  if (q.hash)
    sides = [
      q.parent ? { path: before, source: { at: 'rev', rev: q.parent } } : null,
      { path, source: { at: 'rev', rev: q.hash } },
    ]
  else if (q.untracked) sides = [null, { path, source: { at: 'disk' } }]
  else if (q.staged)
    sides = [
      { path: before, source: { at: 'rev', rev: 'HEAD' } },
      { path, source: { at: 'index' } },
    ]
  else
    sides = [
      { path, source: { at: 'index' } },
      { path, source: { at: 'disk' } },
    ]
  return [added ? null : sides[0], deleted ? null : sides[1]]
}

const figure = (label: string, r: Loaded): string => {
  const body = r?.url
    ? `<div class="c-imgdiff_box"><img src="${r.url}" alt="${label}"></div>`
    : `<div class="c-imgdiff_none">${r?.size ? 'Too large to preview' : 'Not in this version'}</div>`
  const size = r?.url ? `<span>${formatSize(r.size)}</span>` : ''
  return `<figure class="c-imgdiff_side"><figcaption><b>${esc(label)}</b>${size}<span class="js-dim"></span></figcaption>${body}</figure>`
}

const showImageDiff = async (
  host: HTMLElement,
  repo: string,
  q: DiffQuery,
  res: DiffResult,
): Promise<void> => {
  const key = JSON.stringify(q) + res.diff
  if (host.dataset.img === key) return
  diffMessage(host, 'Loading images…')
  host.dataset.img = key
  const load = (s: Side): Promise<Loaded> =>
    s ? request('git.image', { repo, ...s }).catch(() => null) : Promise.resolve(null)
  const sides = imageSides(q, res.diff)
  const [a, b] = await Promise.all(sides.map(load))
  if (host.dataset.img !== key) return
  // An added or deleted image has one version: show just that one.
  const figs = [sides[0] && figure('Before', a), sides[1] && figure('After', b)]
  host.innerHTML = `<div class="c-imgdiff">${figs.filter(Boolean).join('')}</div>`
  for (const img of host.querySelectorAll('img'))
    img.addEventListener('load', () => {
      const dim = img.closest('figure')?.querySelector('.js-dim')
      if (dim) dim.textContent = `${img.naturalWidth} × ${img.naturalHeight}`
    })
}

/** Shows a file's diff in host; a binary image shows its two versions instead. */
export const showFileDiff = (
  host: HTMLElement,
  repo: string,
  q: DiffQuery,
  res: DiffResult,
  opts: { files?: boolean } = {},
): { add: number; del: number } => {
  if (IMAGE.test(q.path ?? '') && BINARY.test(res.diff)) {
    void showImageDiff(host, repo, q, res)
    return { add: 0, del: 0 }
  }
  delete host.dataset.img
  return showDiff(host, res, { ...opts, path: q.path })
}
