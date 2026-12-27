import { createEffect, createRoot } from 'solid-js'
import { createStore } from 'solid-js/store'
import { load, save } from '../lib/storage'
import { clamp, isRecord } from '../lib/util'

export interface Theme {
  id: string
  name: string
  bg: string
  surface: string
  text: string
  accent: string
}

export const THEMES: Theme[] = [
  { id: 'night', name: 'Noite', bg: '#15181b', surface: '#1e2327', text: '#f2f4f5', accent: '#f0b429' },
  { id: 'mist', name: 'Névoa', bg: '#eef1f3', surface: '#ffffff', text: '#1a2024', accent: '#f0b429' },
  { id: 'mono', name: 'Grafite', bg: '#0c0c0d', surface: '#18181a', text: '#ededee', accent: '#ededee' },
  { id: 'fern', name: 'Samambaia', bg: '#121a16', surface: '#1a251f', text: '#eaf2ec', accent: '#6fcf97' },
  { id: 'tide', name: 'Maré', bg: '#101a26', surface: '#182536', text: '#e8f0f8', accent: '#5fb3f0' },
  { id: 'peony', name: 'Peônia', bg: '#f7eff2', surface: '#ffffff', text: '#2c1a22', accent: '#d6487e' },
  { id: 'klyro', name: 'Klyro', bg: '#100b0c', surface: '#1c1314', text: '#f6eeee', accent: '#e5484d' }
]

export const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
export const FLAT = BANDS.map(() => 0)

export interface Settings {
  language: 'pt' | 'en'
  country: string
  /** `auto` follows the system between Noite and Névoa. */
  theme: string
  customThemes: Theme[]
  coverAccent: boolean
  showVideo: boolean
  eqOn: boolean
  eq: number[]
  jamName: string
  /** Desktop only: another server for the rooms, for who runs their own. */
  jamServer: string
  /** Desktop only. */
  autoUpdate: boolean
  plugins: Record<string, { on: boolean; config: Record<string, unknown> }>
  external: { code: string }[]
}

const HEX = /^#[0-9a-f]{6}$/i

export function readTheme(raw: unknown): Theme | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null
  const colors = [raw.bg, raw.surface, raw.text, raw.accent]
  if (!colors.every((color) => typeof color === 'string' && HEX.test(color))) return null
  const [bg, surface, text, accent] = colors as [string, string, string, string]
  const id = typeof raw.id === 'string' && raw.id.startsWith('custom-') ? raw.id : `custom-${crypto.randomUUID()}`
  return { id, name: raw.name.slice(0, 40), bg, surface, text, accent }
}

function defaults(): Settings {
  const [language = 'pt', region] = (typeof navigator === 'undefined' ? 'pt-BR' : navigator.language).split('-')
  return {
    language: language === 'pt' ? 'pt' : 'en',
    country: region?.length === 2 ? region.toUpperCase() : language === 'pt' ? 'BR' : 'US',
    theme: 'auto',
    customThemes: [],
    coverAccent: true,
    showVideo: true,
    eqOn: false,
    eq: FLAT,
    jamName: '',
    jamServer: '',
    autoUpdate: true,
    plugins: {},
    external: []
  }
}

export function readSettings(raw: unknown): Settings {
  const base = defaults()
  if (!isRecord(raw)) return base
  const out = { ...base } as Record<string, unknown>
  for (const [key, fallback] of Object.entries(base)) {
    const value = raw[key]
    if (typeof value === typeof fallback && Array.isArray(value) === Array.isArray(fallback) && value !== null) out[key] = value
  }
  const settings = out as unknown as Settings
  settings.language = settings.language === 'en' ? 'en' : 'pt'
  settings.country = /^[A-Z]{2}$/.test(settings.country) ? settings.country : base.country
  settings.customThemes = settings.customThemes.map(readTheme).filter((theme) => theme !== null)
  settings.eq = BANDS.map((_, i) => clamp(Number(settings.eq[i]) || 0, -12, 12))
  settings.external = settings.external.filter((plugin) => isRecord(plugin) && typeof plugin.code === 'string')
  settings.plugins = Object.fromEntries(
    Object.entries(settings.plugins)
      .filter(([, value]) => isRecord(value))
      .map(([id, value]) => [id, { on: value.on === true, config: isRecord(value.config) ? value.config : {} }])
  )
  return settings
}

const [settings, setSettings] = createStore<Settings>(readSettings(load('settings')))
export { settings, setSettings }

createRoot(() => createEffect(() => save('settings', settings)))
