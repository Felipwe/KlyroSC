import { createSignal } from 'solid-js'
import type { Track } from '../lib/types'

export interface MenuAction {
  label: string
  run: () => void
}

export interface Menu {
  track: Track
  x: number
  y: number
  extra: MenuAction[]
}

export interface Dialog {
  title: string
  text?: string
  field?: { label: string; value: string }
  confirm: string
  danger?: boolean
  run: (value: string) => void
}

export const [menu, setMenu] = createSignal<Menu | null>(null)
export const [dialog, setDialog] = createSignal<Dialog | null>(null)
export const [nowOpen, setNowSignal] = createSignal(false)
export const [nowTab, setNowTab] = createSignal<'lyrics' | 'queue'>('lyrics')
export const [jamOpen, setJamOpen] = createSignal(false)

/** The cover grows from the dock into the full player where the browser can animate it. */
export function setNowOpen(open: boolean) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || calm) setNowSignal(open)
  else document.startViewTransition(() => void setNowSignal(open))
}

export function openMenu(event: MouseEvent, track: Track, extra: MenuAction[] = []) {
  event.preventDefault()
  event.stopPropagation()
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  // The keyboard and the button have no useful pointer position.
  const pointer = event.type === 'contextmenu' && event.clientX > 0
  setMenu({ track, extra, x: pointer ? event.clientX : box.right, y: pointer ? event.clientY : box.bottom })
}
