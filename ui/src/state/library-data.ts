import type { Track } from '../lib/types'
import { isRecord, readTrack } from '../lib/util'

export interface Playlist {
  id: string
  name: string
  tracks: Track[]
}

export interface Library {
  liked: Track[]
  playlists: Playlist[]
  history: { track: Track; at: number }[]
}

export const HISTORY = 500
const isTrack = (track: Track | null): track is Track => track !== null
const tracksOf = (raw: unknown) => (Array.isArray(raw) ? raw.map(readTrack).filter(isTrack) : [])

/** Reads a saved library or a backup, including `library.json` from KlyroSC. */
export function readLibrary(raw: unknown): Library {
  const data = isRecord(raw) ? raw : {}
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
  return {
    liked: 'favorites' in data ? tracksOf(list(data.favorites).map((entry) => entry.track)) : tracksOf(data.liked),
    playlists: list(data.playlists).map((playlist) => ({
      id: typeof playlist.id === 'string' ? playlist.id : crypto.randomUUID(),
      name: typeof playlist.name === 'string' ? playlist.name.slice(0, 120) : 'Playlist',
      tracks: tracksOf(playlist.tracks)
    })),
    history: list(data.history)
      .flatMap((entry) => {
        const track = readTrack(entry.track)
        const at = Number(entry.at ?? entry.playedAt)
        return track && at > 0 ? [{ track, at }] : []
      })
      .slice(0, HISTORY)
  }
}

/** Adds a backup to what is already saved; nothing is replaced. */
export function merged(current: Library, incoming: Library): Library {
  const union = (a: Track[], b: Track[]) => [...new Map([...a, ...b].map((track) => [track.id, track])).values()]
  const known = new Map(current.playlists.map((playlist) => [playlist.id, playlist]))
  for (const playlist of incoming.playlists) {
    const mine = known.get(playlist.id)
    known.set(playlist.id, mine ? { ...mine, tracks: union(mine.tracks, playlist.tracks) } : playlist)
  }
  const history = [...current.history, ...incoming.history].sort((a, b) => b.at - a.at)
  return { liked: union(current.liked, incoming.liked), playlists: [...known.values()], history: history.slice(0, HISTORY) }
}
