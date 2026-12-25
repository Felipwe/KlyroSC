import { createEffect, createRoot, createSignal } from 'solid-js'
import { type Rgb, contrast, coverColor, luminance, parseHex, readable, toHex } from '../lib/color'
import { on } from '../lib/bus'
import { sized } from '../lib/util'
import { THEMES, settings } from './settings'

const light = matchMedia('(prefers-color-scheme: light)')
const [systemLight, setSystemLight] = createSignal(light.matches)
light.addEventListener('change', (event) => setSystemLight(event.matches))

const [cover, setCover] = createSignal<Rgb | null>(null)

export const theme = () => {
  const id = settings.theme === 'auto' ? (systemLight() ? 'mist' : 'night') : settings.theme
  return [...THEMES, ...settings.customThemes].find((candidate) => candidate.id === id) ?? THEMES[0]!
}

export function startTheme() {
  let wanted: string | null = null
  on('track', async (track) => {
    wanted = track?.artwork ?? null
    const color = wanted ? await coverColor(sized(wanted, 'small')!) : null
    if (wanted === (track?.artwork ?? null)) setCover(color)
  })
  createRoot(() =>
    createEffect(() => {
      const current = theme()
      const [bg, accent] = [parseHex(current.bg), (settings.coverAccent && cover()) || parseHex(current.accent)]
      const ink = contrast(accent, [16, 18, 20]) >= contrast(accent, [255, 255, 255]) ? '#101214' : '#ffffff'
      const root = document.documentElement
      const set = (name: string, value: string) => root.style.setProperty(name, value)
      set('--bg', current.bg)
      set('--surface', current.surface)
      set('--text', current.text)
      set('--accent', toHex(accent))
      set('--accent-text', toHex(readable(accent, bg)))
      set('--on-accent', ink)
      root.style.colorScheme = luminance(bg) < 0.18 ? 'dark' : 'light'
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', current.bg)
    })
  )
}
