// Drives the demo video: the chapter row seeks it and marks the chapter playing, the recording follows
// the visitor's light or dark scheme (keeping the place in the chapter when the scheme changes), and
// the video plays muted while it is on screen unless the visitor paused it or asked for reduced motion.
import type { Chapter, DemoTheme } from '@/types/home.types'

type Source = { src: string; poster: string; chapters: Chapter[] }

const DARK = '(prefers-color-scheme: dark)'

const chapterAt = (chapters: Chapter[], time: number): number =>
  chapters.reduce((found, chapter, index) => (time >= chapter.time - 0.05 ? index : found), 0)

const play = (video: HTMLVideoElement): void => {
  video.play().catch(() => {
    // Autoplay refused: the poster and the native controls stay.
  })
}

export const initDemoPlayer = (root: HTMLElement): void => {
  const video = root.querySelector('video')
  if (!video) return
  const sources = JSON.parse(root.dataset.sources ?? '{}') as Record<DemoTheme, Source>
  const rows = [...root.querySelectorAll<HTMLAnchorElement>('a[data-chapter]')]
  const scheme = matchMedia(DARK)
  let theme: DemoTheme = scheme.matches ? 'dark' : 'light'
  const chapters = (): Chapter[] => sources[theme].chapters
  video.poster = sources[theme].poster

  const mark = (): void => {
    const current = chapters()[chapterAt(chapters(), video.currentTime)]?.id
    rows.forEach((row) => {
      const on = row.dataset.chapter === current
      row.classList.toggle('is-active', on)
      if (on) row.setAttribute('aria-current', 'true')
      else row.removeAttribute('aria-current')
    })
  }

  rows.forEach((row) => {
    row.addEventListener('click', (event) => {
      event.preventDefault()
      const chapter = chapters().find((item) => item.id === row.dataset.chapter)
      if (!chapter) return
      video.currentTime = chapter.time
      play(video)
      mark()
    })
  })

  const load = (next: DemoTheme, from: number): void => {
    const playing = !video.paused
    video.poster = sources[next].poster
    video.src = sources[next].src
    video.addEventListener(
      'loadedmetadata',
      () => {
        video.currentTime = Math.min(from, Math.max(0, video.duration - 0.1))
        if (playing) play(video)
      },
      { once: true },
    )
  }

  const setTheme = (next: DemoTheme): void => {
    if (next === theme || !sources[next]) return
    const index = chapterAt(chapters(), video.currentTime)
    const into = video.currentTime - (chapters()[index]?.time ?? 0)
    theme = next
    load(next, (chapters()[index]?.time ?? 0) + into)
  }

  // A browser that ignores media on <source> picks the first one; put the right recording back.
  if (video.currentSrc && !video.currentSrc.endsWith(sources[theme].src)) load(theme, 0)
  scheme.addEventListener('change', (event) => setTheme(event.matches ? 'dark' : 'light'))
  video.addEventListener('timeupdate', mark)

  if (!('IntersectionObserver' in window)) return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let onScreen = false
  let held = false
  let autoPause = false
  video.addEventListener('pause', () => {
    if (autoPause) autoPause = false
    else if (onScreen) held = true
  })
  video.addEventListener('play', () => {
    held = false
  })
  new IntersectionObserver(
    ([entry]) => {
      onScreen = entry.isIntersecting
      if (onScreen && !held) play(video)
      if (!onScreen && !video.paused) {
        autoPause = true
        video.pause()
      }
    },
    { threshold: 0.4 },
  ).observe(video)
}
