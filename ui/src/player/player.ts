import { batch, createSignal } from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'
import { ApiError, api } from '../lib/api'
import { emit } from '../lib/bus'
import { load, save } from '../lib/storage'
import type { Playback, Track } from '../lib/types'
import { clamp, isRecord, readTrack, sized } from '../lib/util'
import { t } from '../lib/i18n'
import { settings } from '../state/settings'
import { toast } from '../state/toast'
import { createOutput } from './output'
import * as q from './queue'

/** Alternative versions tried before a song is given up on. */
const MAX_ATTEMPTS = 5
/** Stops skipping when this many songs in a row cannot be played. */
const MAX_SKIPS = 3
/** Stream urls are signed and expire quickly. */
const PREPARED_LIFE = 90_000

interface PlayerState {
  queue: q.Queue
  playing: boolean
  loading: boolean
  playback: Playback | null
  volume: number
  muted: boolean
}

export interface RemoteState {
  track: Track | null
  queue: Track[]
  playing: boolean
  position: number
}

function restore(): { queue: q.Queue; position: number; volume: number } {
  const raw = load('player')
  const blank = { queue: q.emptyQueue(), position: 0, volume: 0.8 }
  if (!isRecord(raw)) return blank
  const tracks = Array.isArray(raw.tracks) ? raw.tracks.map(readTrack).filter((track) => track !== null) : []
  const index = typeof raw.index === 'number' && tracks[raw.index] ? raw.index : tracks.length ? 0 : -1
  const repeat = raw.repeat === 'all' || raw.repeat === 'one' ? raw.repeat : 'off'
  return {
    queue: { ...blank.queue, tracks, index, repeat },
    position: Number(raw.position) || 0,
    volume: typeof raw.volume === 'number' ? clamp(raw.volume, 0, 1) : blank.volume
  }
}

const saved = restore()
const [state, setState] = createStore<PlayerState>({
  queue: saved.queue,
  playing: false,
  loading: false,
  playback: null,
  volume: saved.volume,
  muted: false
})
const [position, setPosition] = createSignal(saved.position)
const [measured, setMeasured] = createSignal(0)

export { position }
export const player = state
export const current = () => q.currentOf(state.queue)
export const upcoming = () => q.upcomingOf(state.queue)
export const duration = () => measured() || current()?.duration || 0

let excluded: string[] = []
let skips = 0
let request: AbortController | null = null
let prepared: { id: string; at: number; playback: Playback } | null = null
let preparing = ''
let lastProgress = 0
/** When the stream in use was resolved. */
let loadedAt = 0
/** The browser is holding the sound back until the listener clicks. */
let held = false

/** Hooks filled by the Jam, so the player does not depend on it. */
export const room = {
  /** False when only the host may control playback. */
  allowed: () => true,
  /** False when somebody else moves the queue forward. */
  leads: () => true,
  changed: () => {},
  /** Goes to where everybody is now. */
  catchUp: () => {}
}

const matching = () => settings.plugins['play-anything']?.on ?? true

const persist = () =>
  save('player', {
    tracks: unwrap(state.queue).tracks.slice(Math.max(0, state.queue.index - 20), state.queue.index + 300),
    index: Math.min(state.queue.index, 20),
    repeat: state.queue.repeat,
    position: Math.floor(position()),
    volume: state.volume
  })

const output = createOutput({
  time(at, total) {
    setPosition(at)
    if (total > 0) setMeasured(total)
    const now = Date.now()
    if (state.playing && Math.abs(now - lastProgress) >= 1000) {
      lastProgress = now
      emit('progress', { position: at, duration: duration() })
      mediaPosition()
      if (Math.floor(at) % 5 === 0) persist()
      if (duration() > 0 && duration() - at < 20) void prepareNext()
    }
  },
  playing(playing) {
    if (playing) {
      skips = 0
      held = false
    }
    if (state.playing === playing) return
    setState('playing', playing)
    emit('state', { playing })
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  },
  waiting: (loading) => setState('loading', loading),
  ended() {
    if (!room.leads()) return setState('playing', false)
    void advance(true)
  },
  failed: () => void retry(),
  refused() {
    batch(() => (setState('playing', false), setState('loading', false)))
    held = true
    toast(t('needsClick'), { label: t('play'), run: release }, true)
  }
})
output.volume(saved.volume)

/** Starts what the browser refused to start. Not an action on the room: everybody else is already listening. */
function release() {
  if (!held) return
  held = false
  output.play()
  room.catchUp()
}

async function begin(at = 0, play = true) {
  const track = unwrap(state).queue.tracks[state.queue.index]
  if (!track) return
  request?.abort()
  held = false
  const mine = (request = new AbortController())
  batch(() => {
    setState({ loading: play, playback: null })
    setPosition(at)
    setMeasured(0)
  })
  try {
    const ready = prepared?.id === track.id && Date.now() - prepared.at < PREPARED_LIFE && !excluded.length ? prepared.playback : null
    prepared = null
    const playback = ready ?? (await api.play(track, matching(), excluded, mine.signal))
    if (mine.signal.aborted) return
    setState('playback', playback)
    loadedAt = Date.now()
    // Playlist rows from Spotify come without covers.
    if (!track.artwork && playback.via.artwork) {
      setState('queue', 'tracks', state.queue.index, 'artwork', playback.via.artwork)
      mediaMetadata(current())
    }
    output.load(playback.stream, at, play)
  } catch (error) {
    if (mine.signal.aborted) return
    const code = error instanceof ApiError ? error.code : 'upstream'
    setState('loading', false)
    if (code === 'unplayable') giveUp(track)
    else {
      setState('playing', false)
      toast(t(code === 'offline' ? 'offline' : 'serviceDown'), { label: t('retry'), run: () => void begin(at) })
    }
  }
}

/** What was loaded would not play here: ask for another version of the same song. */
async function retry() {
  const track = current()
  const failed = state.playback?.via.id
  if (!track) return
  // Paused for a while: the address expired, the version is fine.
  if (failed && Date.now() - loadedAt > PREPARED_LIFE) return void (await begin(position()))
  if (!failed || excluded.length >= MAX_ATTEMPTS || excluded.includes(failed)) return giveUp(track)
  excluded = [...excluded, failed]
  await begin(position())
}

function giveUp(track: Track) {
  output.stop()
  batch(() => (setState('playing', false), setState('loading', false)))
  toast(t(matching() ? 'noVersion' : 'enableMatching', { title: track.title }))
  if (++skips < MAX_SKIPS && room.leads() && state.queue.repeat !== 'one') void advance(true)
}

async function prepareNext() {
  const index = q.nextIndex(state.queue, true)
  const track = index === null ? null : unwrap(state).queue.tracks[index]
  if (!track || preparing === track.id || prepared?.id === track.id) return
  preparing = track.id
  try {
    prepared = { id: track.id, at: Date.now(), playback: await api.play(track, matching(), []) }
  } catch {
    // The real attempt will report the problem.
  } finally {
    setTimeout(() => (preparing = ''), 10_000)
  }
}

function select(index: number, at = 0, play = true) {
  excluded = []
  setState('queue', 'index', index)
  const track = current()
  emit('track', track ? { ...unwrap(track) } : null)
  mediaMetadata(track)
  void begin(at, play)
  persist()
}

/** Every action of the listener goes through here, so rooms can veto and follow it. */
function act(run: () => void) {
  if (!room.allowed()) return toast(t('hostOnly'))
  run()
  room.changed()
}

/** Lets a plugin add songs right before the queue would end. */
export const beforeEnd: { fill: (() => Promise<void>) | null } = { fill: null }

async function advance(auto: boolean) {
  if (q.nextIndex(state.queue, auto) === null) {
    const last = current()?.id
    await beforeEnd.fill?.().catch(() => {})
    // Another song was chosen while the radio was looking for more.
    if (current()?.id !== last) return
  }
  const index = q.nextIndex(state.queue, auto)
  if (index === null) {
    output.pause()
    setState('playing', false)
    emit('state', { playing: false })
    return
  }
  select(index)
  room.changed()
}

export const playTracks = (tracks: readonly Track[], index = 0) =>
  act(() => {
    if (!tracks[index]) return
    setState('queue', q.start(unwrap(state).queue, tracks.map((track) => ({ ...unwrap(track) })), index))
    select(state.queue.index)
  })

export const toggle = () => {
  if (held) return release()
  act(() => {
    if (!current()) return
    if (state.playing || state.loading) {
      request?.abort()
      output.pause()
      setState({ playing: false, loading: false })
    } else if (state.playback) {
      output.play()
      // Reflected at once so a room hears the intent, not the later event.
      setState('playing', true)
    } else return void begin(position())
    emit('state', { playing: state.playing })
  })
}
export const pause = () => void ((state.playing || state.loading) && toggle())
export const resume = () => void (state.playing || state.loading || toggle())
export const next = () => (room.allowed() ? void advance(false) : toast(t('hostOnly')))
export const previous = () =>
  act(() => {
    if (position() > 4 || state.queue.index <= 0) return seekTo(0)
    select(state.queue.index - 1)
  })
export const jump = (index: number) => act(() => select(index))

function seekTo(seconds: number) {
  setPosition(clamp(seconds, 0, duration() || seconds))
  output.seek(position())
}
export const seek = (seconds: number) => act(() => seekTo(seconds))

const change = (update: (queue: q.Queue) => q.Queue) =>
  act(() => {
    setState('queue', update(unwrap(state).queue))
    persist()
  })

/** In a room closed to guests, adding becomes a request to the host. */
export const requests: { add: ((track: Track) => boolean) | null } = { add: null }

export const enqueue = (...tracks: Track[]) => {
  const plain = tracks.map((track) => ({ ...unwrap(track) }))
  if (plain[0] && requests.add?.(plain[0])) return
  if (!current()) return playTracks(plain)
  change((queue) => q.append(queue, plain))
}
export const playNext = (track: Track) =>
  current() ? change((queue) => q.insertNext(queue, { ...unwrap(track) })) : playTracks([track])
export const removeFromQueue = (at: number) => change((queue) => q.removeAt(queue, at))
export const moveInQueue = (from: number, to: number) => change((queue) => q.moveAt(queue, from, to))
export const toggleShuffle = () => change((queue) => q.setShuffle(queue, !queue.shuffle))
export const cycleRepeat = () =>
  setState('queue', 'repeat', (repeat) => (repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'))
/** Adds radio songs quietly: it is the queue continuing, not an action. */
export const extend = (tracks: Track[]) => setState('queue', q.append(unwrap(state).queue, tracks))

export function setVolume(level: number) {
  setState({ volume: clamp(level, 0, 1), muted: false })
  output.volume(state.volume)
  persist()
}
export function toggleMute() {
  setState('muted', !state.muted)
  output.volume(state.muted ? 0 : state.volume)
}

export const snapshot = (): RemoteState => ({
  track: current() ? { ...unwrap(current()!) } : null,
  queue: unwrap(state).queue.tracks.slice(state.queue.index + 1, state.queue.index + 101),
  playing: state.playing || state.loading,
  position: position()
})

/** Follows a room. Small differences are left alone: correcting them would be audible. */
export function follow(remote: RemoteState) {
  if (!remote.track) return
  const same = current()?.id === remote.track.id
  setState('queue', { tracks: [remote.track, ...remote.queue], index: 0, shuffle: false, original: null })
  if (!same) return select(0, remote.position, remote.playing)
  if ((state.loading || held) && remote.playing) return
  if (Math.abs(position() - remote.position) > 2) seekTo(remote.position)
  if (remote.playing === state.playing) return
  if (!remote.playing) output.pause()
  else if (state.playback) output.play()
  else void begin(remote.position)
}

function mediaMetadata(track: Track | null) {
  document.title = track ? `${track.title} · ${track.artist}` : 'XmrSC'
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = track
    ? new MediaMetadata({
        title: track.title,
        artist: track.artist,
        artwork: track.artwork ? [{ src: sized(track.artwork, 'large')!, sizes: '500x500' }] : []
      })
    : null
}

function mediaPosition() {
  if (!('mediaSession' in navigator) || !(duration() > 0)) return
  navigator.mediaSession.setPositionState({ duration: duration(), position: clamp(position(), 0, duration()) })
}

export function startPlayer() {
  const track = current()
  if (track) {
    emit('track', { ...unwrap(track) })
    document.title = 'XmrSC'
  }
  // Sent by the tray menu of the desktop app.
  addEventListener('xmrsc:control', (event) => {
    const action = (event as CustomEvent<string>).detail
    if (action === 'toggle') toggle()
    if (action === 'next') next()
    if (action === 'previous') previous()
  })
  if (!('mediaSession' in navigator)) return
  const handle = (action: MediaSessionAction, run: MediaSessionActionHandler) => {
    try {
      navigator.mediaSession.setActionHandler(action, run)
    } catch {
      // Not every browser knows every action.
    }
  }
  handle('play', resume)
  handle('pause', pause)
  handle('nexttrack', next)
  handle('previoustrack', previous)
  handle('seekto', (details) => void (details.seekTime !== undefined && seek(details.seekTime)))
}
