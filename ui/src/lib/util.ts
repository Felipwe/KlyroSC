import type { Track } from './types'

export const clock = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const tail = String(s).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${tail}` : `${m}:${tail}`
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function shuffled<T>(items: readonly T[], random = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items]
  const [item] = out.splice(from, 1)
  if (item !== undefined) out.splice(to, 0, item)
  return out
}

const SOURCES = ['soundcloud', 'youtube', 'spotify', 'catalog']
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const https = (value: unknown) => (/^https:\/\//.test(text(value)) ? text(value) : null)

/** Reads a stored track. Also understands the numeric SoundCloud ids of KlyroSC 1.x/2.x. */
export function readTrack(raw: unknown): Track | null {
  if (!isRecord(raw) || !text(raw.title)) return null
  const legacy = typeof raw.id === 'number'
  const id = legacy ? `sc:${raw.id}` : text(raw.id)
  if (!/^(sc|yt|sp|ct):[\w:-]+$/.test(id)) return null
  const artistId = legacy && typeof raw.artistId === 'number' && raw.artistId > 0 ? `sc:${raw.artistId}` : text(raw.artistId)
  return {
    id,
    source: legacy ? 'soundcloud' : ((SOURCES.includes(text(raw.source)) ? raw.source : 'catalog') as Track['source']),
    title: text(raw.title),
    artist: text(raw.artist),
    artistId: artistId || null,
    artwork: https(raw.artwork),
    duration: typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 0,
    url: https(raw.url) ?? '',
    access: legacy
      ? raw.snippet === true
        ? 'preview'
        : 'full'
      : ((['full', 'preview', 'blocked', 'match'].includes(text(raw.access)) ? raw.access : 'full') as Track['access'])
  }
}

export const sized = (url: string | null, size: 'small' | 'large'): string | null => {
  if (!url || size === 'large') return url
  return url
    .replace('-t500x500.', '-t120x120.')
    .replace('=w544-h544', '=w120-h120')
    .replace('500x500bb', '120x120bb')
}

export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const pickFile = (accept: string): Promise<File | null> =>
  new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept })
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
