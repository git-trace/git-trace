// A fixed-row-height virtual list: only the rows in view (plus a margin) exist in the DOM, so a log of
// 50 000 commits or a diff of 20 000 lines scrolls as smoothly as one of 50.
import { rafThrottle } from './dom.utils.ts'

export type VirtualListOptions = {
  /** The scrolling element; the list owns its content. */
  scroller: HTMLElement
  rowHeight: number
  /** HTML of row i; the list adds no wrapper, so the row sets its own data-i. */
  render: (i: number) => string
  /** Rows rendered beyond each edge of the view. */
  overscan?: number
  /** After each render, with the first and last row in view: load more, measure. */
  onRender?: (first: number, last: number) => void
}

export type VirtualList = ReturnType<typeof createVirtualList>

export const createVirtualList = (o: VirtualListOptions) => {
  const overscan = o.overscan ?? 12
  const sizer = document.createElement('div')
  sizer.className = 'c-vlist'
  const win = document.createElement('div')
  win.className = 'c-vlist_win'
  sizer.append(win)
  o.scroller.replaceChildren(sizer)
  let count = 0
  let shown = ''

  const render = (force = false): void => {
    const { scrollTop, clientHeight } = o.scroller
    const first = Math.max(0, Math.floor(scrollTop / o.rowHeight) - overscan)
    const last = Math.min(count, Math.ceil((scrollTop + clientHeight) / o.rowHeight) + overscan)
    const key = `${first}:${last}:${count}`
    if (!force && key === shown) return
    shown = key
    let html = ''
    for (let i = first; i < last; i++) html += o.render(i)
    win.innerHTML = html
    win.style.transform = `translateY(${first * o.rowHeight}px)`
    o.onRender?.(
      Math.floor(scrollTop / o.rowHeight),
      Math.ceil((scrollTop + clientHeight) / o.rowHeight),
    )
  }
  const onScroll = rafThrottle(() => render())
  o.scroller.addEventListener('scroll', onScroll, { passive: true })
  const resize = new ResizeObserver(() => render())
  resize.observe(o.scroller)

  return {
    get count() {
      return count
    },
    /** New row count; rows keep their indexes, so call refresh() when their content changed too. */
    setCount(n: number, refresh = true): void {
      count = n
      sizer.style.height = `${n * o.rowHeight}px`
      render(refresh)
    },
    /** Redraws the rows in view (a selection or a label changed). */
    refresh: (): void => render(true),
    /** Minimum content width, for lists that scroll sideways. */
    setWidth(css: string): void {
      sizer.style.minWidth = css
    },
    /** Scrolls row i into view: 'nearest' moves only when it is outside, 'center' centres it. */
    scrollTo(i: number, block: 'nearest' | 'center' | 'start' = 'nearest'): void {
      const top = i * o.rowHeight
      const view = o.scroller.clientHeight
      const cur = o.scroller.scrollTop
      if (block === 'start') o.scroller.scrollTop = top
      else if (block === 'center') o.scroller.scrollTop = top - (view - o.rowHeight) / 2
      else if (top < cur) o.scroller.scrollTop = top
      else if (top + o.rowHeight > cur + view) o.scroller.scrollTop = top + o.rowHeight - view
      render()
    },
    /** Rows fully visible, for PageUp and PageDown. */
    pageSize: (): number => Math.max(1, Math.floor(o.scroller.clientHeight / o.rowHeight) - 1),
    destroy(): void {
      o.scroller.removeEventListener('scroll', onScroll)
      resize.disconnect()
    },
  }
}
