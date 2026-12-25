import { on } from '../lib/bus'
import { t } from '../lib/i18n'
import type { Track } from '../lib/types'
import { isRecord, readTrack } from '../lib/util'
import { current, enqueue, next, pause, player, position, previous, resume, seek } from '../player/player'
import { toast } from '../state/toast'
import type { Manifest, Permission } from './sandbox-manifest'

interface Store {
  get: () => unknown
  set: (value: unknown) => void
}

const track = (value: Track | null) => (value ? { ...value } : null)

const needs = (method: string): Permission | null =>
  method === 'fetch'
    ? 'network'
    : method === 'notify' || method === 'toast'
      ? 'notifications'
      : method.startsWith('storage.')
        ? 'storage'
        : method.startsWith('player.') && method !== 'player.state'
          ? 'player'
          : null

async function answer(manifest: Manifest, store: Store, method: string, args: unknown[]): Promise<unknown> {
  const permission = needs(method)
  if (permission && !manifest.permissions.includes(permission)) throw new Error(`missing permission: ${permission}`)
  switch (method) {
    case 'player.state':
      return { track: track(current()), playing: player.playing, position: position() }
    case 'player.play':
      return resume()
    case 'player.pause':
      return pause()
    case 'player.next':
      return void next()
    case 'player.previous':
      return previous()
    case 'player.seek':
      return seek(Number(args[0]) || 0)
    case 'player.enqueue': {
      const wanted = readTrack(args[0])
      if (!wanted) throw new Error('invalid track')
      return enqueue(wanted)
    }
    case 'toast':
      return toast(`${manifest.name}: ${String(args[0]).slice(0, 200)}`)
    case 'notify':
      if (Notification.permission === 'default') await Notification.requestPermission()
      if (Notification.permission === 'granted') new Notification(String(args[0]), { body: String(args[1] ?? '') })
      return
    case 'storage.get':
      return store.get()
    case 'storage.set': {
      if (JSON.stringify(args[0] ?? null).length > 100_000) throw new Error('storage limit is 100 KB')
      return store.set(args[0])
    }
    case 'fetch': {
      const url = new URL(String(args[0]))
      // Our own API and local services are out of reach.
      if (url.protocol !== 'https:' || url.origin === location.origin) throw new Error('only external https urls')
      const init = isRecord(args[1]) ? args[1] : {}
      const response = await fetch(url, {
        method: typeof init.method === 'string' ? init.method : 'GET',
        headers: isRecord(init.headers) ? (init.headers as Record<string, string>) : {},
        body: typeof init.body === 'string' ? init.body : undefined,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(20_000)
      })
      return { ok: response.ok, status: response.status, text: await response.text() }
    }
  }
  throw new Error(`unknown method: ${method}`)
}

/** Runs a third-party plugin in an isolated frame. Returns how to stop it. */
export function runSandboxed(code: string, manifest: Manifest, store: Store, fail: () => void): () => void {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.hidden = true
  frame.src = '/plugin-host.html'
  let errors = 0
  // The frame has no origin of its own, so '*' is the only possible target.
  const post = (message: unknown) => frame.contentWindow?.postMessage(message, '*')

  const receive = async (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || !isRecord(event.data)) return
    const message = event.data
    if (message.t === 'ready') post({ t: 'run', code })
    if (message.t === 'log') console.info(`[${manifest.id}]`, message.text)
    if (message.t === 'error') {
      console.warn(`[${manifest.id}]`, message.error)
      if (++errors >= 5) {
        toast(t('pluginError', { name: manifest.name, error: String(message.error).slice(0, 80) }))
        fail()
      }
    }
    if (message.t === 'call') {
      try {
        const value = await answer(manifest, store, String(message.method), Array.isArray(message.args) ? message.args : [])
        post({ t: 'reply', id: message.id, value })
      } catch (error) {
        post({ t: 'reply', id: message.id, error: (error as Error).message || 'failed' })
      }
    }
  }
  addEventListener('message', receive)
  document.body.append(frame)
  const stops = [
    on('track', (value) => post({ t: 'event', name: 'track', value })),
    on('state', (value) => post({ t: 'event', name: 'state', value })),
    on('progress', (value) => post({ t: 'event', name: 'progress', value }))
  ]
  return () => {
    removeEventListener('message', receive)
    stops.forEach((stop) => stop())
    frame.remove()
  }
}
