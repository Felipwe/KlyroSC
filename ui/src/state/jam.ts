import { createSignal } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { on } from '../lib/bus'
import { t } from '../lib/i18n'
import { readTrack } from '../lib/util'
import { type RemoteState, follow, requests, room, snapshot } from '../player/player'
import { settings } from './settings'
import { toast } from './toast'

interface Member {
  id: number
  name: string
}

interface Jam {
  code: string
  me: number
  host: number
  open: boolean
  members: Member[]
  chat: { id: number; from: Member; text: string }[]
}

const empty = (): Jam => ({ code: '', me: 0, host: 0, open: true, members: [], chat: [] })
const [jam, setJam] = createStore<Jam>(empty())
const [status, setStatus] = createSignal<'off' | 'connecting' | 'on'>('off')
export { jam, status }

let socket: WebSocket | null = null
/** Server clock minus ours. */
let offset = 0
let timers: ReturnType<typeof setInterval>[] = []
let attempts = 0

export const isHost = () => jam.me !== 0 && jam.me === jam.host
const base = () => (settings.jamServer || location.origin).replace(/\/+$/, '')
export const inviteLink = () => `${base()}/jam/${jam.code}`

const send = (message: unknown) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

const publish = () => {
  if (status() === 'on') send({ t: 'state', state: snapshot() })
}

function receive(message: Record<string, unknown>) {
  if (typeof message.now === 'number') offset = message.now - Date.now()
  switch (message.t) {
    case 'welcome': {
      const returning = attempts > 0
      attempts = 0
      setJam('me', message.id as number)
      setStatus('on')
      if (!returning) toast(t('jamJoined', { code: jam.code }))
      break
    }
    case 'room': {
      const wasAlone = !jam.members.length
      setJam({ host: message.host as number, open: message.open as boolean })
      setJam('members', reconcile(message.members as Member[]))
      // Whoever opens the room brings what they are listening to.
      if (wasAlone && jam.members.length === 1 && snapshot().track) publish()
      break
    }
    case 'state': {
      if (message.by === jam.me) return
      const state = message.state as RemoteState & { at: number }
      const track = readTrack(state.track)
      if (!track) return
      const elapsed = state.playing ? Math.max(0, (Date.now() + offset - state.at) / 1000) : 0
      const queue = state.queue.map(readTrack).filter((entry) => entry !== null)
      follow({ track, queue, playing: state.playing, position: state.position + elapsed })
      break
    }
    case 'chat':
      setJam('chat', (chat) => [...chat, { id: Date.now() + Math.random(), from: message.from as Member, text: String(message.text) }].slice(-200))
      break
    case 'error':
      leaveJam()
      toast(t(message.error === 'full' ? 'jamFull' : 'jamMissing'))
  }
}

export function joinJam(code: string) {
  const wanted = code.trim().toUpperCase()
  if (status() !== 'off' && jam.code === wanted) return
  leaveJam()
  setJam('code', wanted)
  connect()
}

function connect() {
  setStatus('connecting')
  const mine = (socket = new WebSocket(`${base().replace(/^http/, 'ws')}/api/jam/${encodeURIComponent(jam.code)}`))
  mine.onopen = () => mine.send(JSON.stringify({ t: 'hello', name: settings.jamName }))
  mine.onmessage = (event) => mine === socket && receive(JSON.parse(String(event.data)))
  mine.onclose = () => {
    if (mine !== socket) return
    if (++attempts > 5) {
      leaveJam()
      toast(t('jamLost'))
      return
    }
    setStatus('connecting')
    setTimeout(() => mine === socket && connect(), attempts * 1000)
  }
}

export async function createJam() {
  setStatus('connecting')
  try {
    const response = await fetch(`${base()}/api/jam`, { method: 'POST' })
    if (!response.ok) throw new Error()
    joinJam(((await response.json()) as { code: string }).code)
  } catch {
    setStatus('off')
    toast(t('serviceDown'))
  }
}

export function leaveJam() {
  const old = socket
  socket = null
  attempts = 0
  old?.close()
  setJam(reconcile(empty()))
  setStatus('off')
}

export const setJamOpen = (open: boolean) => send({ t: 'open', open })
export const say = (text: string) => void (text.trim() && send({ t: 'chat', text }))

export function startJam() {
  const inside = () => status() === 'on'
  room.allowed = () => !inside() || jam.open || isHost()
  room.leads = () => !inside() || isHost()
  room.changed = publish
  requests.add = (track) => {
    if (!inside() || isHost()) return false
    send({ t: 'add', track })
    toast(t('jamAdded'))
    return true
  }
  for (const timer of timers) clearInterval(timer)
  timers = [
    setInterval(() => send({ t: 'ping' }), 20_000),
    // Keeps everybody within a couple of seconds of the host.
    setInterval(() => void (isHost() && jam.members.length > 1 && snapshot().playing && publish()), 8_000)
  ]
  let started = ''
  on('state', ({ playing }) => {
    // The position is only right once sound comes out.
    const id = snapshot().track?.id ?? ''
    if (playing && isHost() && started !== id) publish()
    if (playing) started = id
  })
}
