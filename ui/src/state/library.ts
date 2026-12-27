import { createEffect, createMemo, createRoot } from 'solid-js'
import { createStore, produce, reconcile, unwrap } from 'solid-js/store'
import { on } from '../lib/bus'
import { loadLarge, saveLarge } from '../lib/storage'
import type { Track } from '../lib/types'
import { moved } from '../lib/util'
import { HISTORY, type Library, type Playlist, merged, readLibrary } from './library-data'

const [library, setLibrary] = createStore<Library>({ liked: [], playlists: [], history: [] })
export { library }

export async function startLibrary() {
  let loaded = true
  try {
    setLibrary(readLibrary(await loadLarge('library')))
  } catch {
    // Without a readable library, saving could overwrite one that is merely unavailable.
    loaded = false
  }
  if (loaded) {
    createRoot(() =>
      createEffect((timer: ReturnType<typeof setTimeout> | undefined) => {
        clearTimeout(timer)
        JSON.stringify(library)
        return setTimeout(() => void saveLarge('library', structuredClone(unwrap(library))), 300)
      }, undefined)
    )
  }
  on('track', (track) => {
    if (!track) return
    const rest = unwrap(library).history.filter((entry) => entry.track.id !== track.id)
    setLibrary('history', [{ track: { ...track }, at: Date.now() }, ...rest].slice(0, HISTORY))
  })
}

// A set, because every visible row asks.
const likedIds = createRoot(() => createMemo(() => new Set(library.liked.map((track) => track.id))))
export const isLiked = (id: string) => likedIds().has(id)

export function toggleLike(track: Track) {
  const plain = { ...unwrap(track) }
  setLibrary('liked', (liked) => (isLiked(track.id) ? liked.filter((other) => other.id !== track.id) : [plain, ...liked]))
}

export function createPlaylist(name: string, tracks: Track[] = []): string {
  const id = crypto.randomUUID()
  setLibrary('playlists', (all) => [{ id, name: name.trim().slice(0, 120) || 'Playlist', tracks: tracks.map((t) => ({ ...unwrap(t) })) }, ...all])
  return id
}

const edit = (id: string, change: (playlist: Playlist) => void) =>
  setLibrary('playlists', (playlist) => playlist.id === id, produce(change))

export const renamePlaylist = (id: string, name: string) => edit(id, (p) => void (p.name = name.trim().slice(0, 120) || p.name))
export const deletePlaylist = (id: string) => setLibrary('playlists', (all) => all.filter((p) => p.id !== id))
export const addToPlaylist = (id: string, track: Track) =>
  edit(id, (p) => void (p.tracks.some((t) => t.id === track.id) || p.tracks.push({ ...unwrap(track) })))
export const removeFromPlaylist = (id: string, trackId: string) =>
  edit(id, (p) => void (p.tracks = p.tracks.filter((t) => t.id !== trackId)))
export const moveInPlaylist = (id: string, from: number, to: number) => edit(id, (p) => void (p.tracks = moved(p.tracks, from, to)))
export const clearHistory = () => setLibrary('history', [])

export function importLibrary(raw: unknown): number {
  const incoming = readLibrary(raw)
  const before = library.liked.length + library.playlists.length
  setLibrary(reconcile(merged(unwrap(library), incoming)))
  return library.liked.length + library.playlists.length - before
}
