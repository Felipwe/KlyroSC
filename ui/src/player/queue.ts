import type { Track } from '../lib/types'
import { moved, shuffled } from '../lib/util'

export type Repeat = 'off' | 'all' | 'one'

export interface Queue {
  tracks: Track[]
  index: number
  shuffle: boolean
  repeat: Repeat
  /** Order to go back to when shuffle is turned off. */
  original: Track[] | null
}

export const emptyQueue = (): Queue => ({ tracks: [], index: -1, shuffle: false, repeat: 'off', original: null })
export const currentOf = (queue: Queue): Track | null => queue.tracks[queue.index] ?? null
export const upcomingOf = (queue: Queue): Track[] => queue.tracks.slice(queue.index + 1)

export function start(queue: Queue, tracks: Track[], index: number, random = Math.random): Queue {
  if (!queue.shuffle) return { ...queue, tracks, index, original: null }
  const first = tracks[index]
  if (!first) return queue
  const rest = tracks.filter((_, i) => i !== index)
  return { ...queue, tracks: [first, ...shuffled(rest, random)], index: 0, original: tracks }
}

export function setShuffle(queue: Queue, on: boolean, random = Math.random): Queue {
  if (on === queue.shuffle) return queue
  if (on) {
    const played = queue.tracks.slice(0, queue.index + 1)
    return { ...queue, shuffle: true, original: queue.tracks, tracks: [...played, ...shuffled(upcomingOf(queue), random)] }
  }
  const current = currentOf(queue)
  if (!queue.original || !current) return { ...queue, shuffle: false, original: null }
  // Songs added or removed while shuffled stay that way.
  const kept = new Set(queue.tracks.map((track) => track.id))
  const known = new Set(queue.original.map((track) => track.id))
  const tracks = [...queue.original.filter((track) => kept.has(track.id)), ...queue.tracks.filter((track) => !known.has(track.id))]
  return { ...queue, shuffle: false, original: null, tracks, index: tracks.findIndex((track) => track.id === current.id) }
}

/** The index to play next, or null at the end. `auto` is a song that ended by itself. */
export function nextIndex(queue: Queue, auto: boolean): number | null {
  if (!queue.tracks.length) return null
  if (auto && queue.repeat === 'one') return queue.index
  if (queue.index + 1 < queue.tracks.length) return queue.index + 1
  return queue.repeat === 'off' ? null : 0
}

export const insertNext = (queue: Queue, track: Track): Queue => ({
  ...queue,
  tracks: [...queue.tracks.slice(0, queue.index + 1), track, ...queue.tracks.slice(queue.index + 1)]
})

export const append = (queue: Queue, tracks: Track[]): Queue => ({ ...queue, tracks: [...queue.tracks, ...tracks] })

/** The playing song cannot be removed or moved. */
export function removeAt(queue: Queue, at: number): Queue {
  if (at === queue.index || !queue.tracks[at]) return queue
  return { ...queue, tracks: queue.tracks.filter((_, i) => i !== at), index: at < queue.index ? queue.index - 1 : queue.index }
}

export function moveAt(queue: Queue, from: number, to: number): Queue {
  if (from <= queue.index || to <= queue.index || to >= queue.tracks.length) return queue
  return { ...queue, tracks: moved(queue.tracks, from, to) }
}
