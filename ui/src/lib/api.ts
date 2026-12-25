import type { Artist, Collection, Lyrics, Opened, Playback, SearchResults, Section, Source, Track } from './types'

export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/${path}`, init)
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiError('offline')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(body?.error ?? 'upstream')
  }
  return (await response.json()) as T
}

const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

const id = encodeURIComponent

export interface ServerConfig {
  version: string
  desktop: boolean
  spotifySearch: boolean
}

export const api = {
  config: () => request<ServerConfig>('config'),
  home: (country: string) => request<Section[]>(`home?country=${id(country)}`),
  search: (q: string, source: Source | null) =>
    request<SearchResults>(`search?q=${id(q)}${source ? `&source=${source}` : ''}`),
  open: (url: string) => request<Opened>(`open?url=${id(url)}`),
  collection: (ref: string) => request<Collection>(`collection/${id(ref)}`),
  artist: (ref: string) => request<Artist>(`artist/${id(ref)}`),
  play: (track: Track, allowMatch: boolean, exclude: string[], signal?: AbortSignal) =>
    post<Playback>('play', { track, allowMatch, exclude }, signal),
  related: (track: Track) => post<Track[]>('related', track),
  lyrics: (track: Track) => post<Lyrics>('lyrics', track),
  presence: (value: unknown) => post<unknown>('desktop/presence', value)
}
