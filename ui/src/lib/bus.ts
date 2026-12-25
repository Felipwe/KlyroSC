import type { Track } from './types'

interface Events {
  track: Track | null
  state: { playing: boolean }
  progress: { position: number; duration: number }
}

type Listener<K extends keyof Events> = (value: Events[K]) => void
const listeners: { [K in keyof Events]: Set<Listener<K>> } = { track: new Set(), state: new Set(), progress: new Set() }

export function on<K extends keyof Events>(event: K, listener: Listener<K>): () => void {
  listeners[event].add(listener)
  return () => void listeners[event].delete(listener)
}

export function emit<K extends keyof Events>(event: K, value: Events[K]): void {
  for (const listener of [...listeners[event]]) {
    try {
      listener(value)
    } catch (error) {
      console.error(`listener for ${event} failed`, error)
    }
  }
}
