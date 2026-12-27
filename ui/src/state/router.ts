import { createSignal } from 'solid-js'

const read = () => location.pathname + location.search
const [route, setRoute] = createSignal(typeof location === 'undefined' ? '/' : read())
const scrolls = new Map<string, number>()
const scroller = () => document.querySelector('main')

export const path = () => route().split('?')[0]!
export const param = (name: string) => new URLSearchParams(route().split('?')[1]).get(name) ?? ''
const decode = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part // A broken link should open the "not found" page, not break the app.
  }
}
export const segments = () => path().split('/').filter(Boolean).map(decode)

export function go(to: string, replace = false) {
  if (to === route()) return
  scrolls.set(route(), scroller()?.scrollTop ?? 0)
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  setRoute(to)
  if (!replace) scroller()?.scrollTo(0, 0)
}

if (typeof addEventListener !== 'undefined') {
  addEventListener('popstate', () => {
    scrolls.set(route(), scroller()?.scrollTop ?? 0)
    setRoute(read())
    const top = scrolls.get(route()) ?? 0
    requestAnimationFrame(() => scroller()?.scrollTo(0, top))
  })
}

export const links = {
  collection: (id: string) => `/collection/${encodeURIComponent(id)}`,
  artist: (id: string) => `/artist/${encodeURIComponent(id)}`,
  playlist: (id: string) => `/playlist/${encodeURIComponent(id)}`,
  search: (q: string) => `/search?q=${encodeURIComponent(q)}`
}
