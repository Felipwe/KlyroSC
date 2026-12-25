import { api } from '../lib/api'
import { on } from '../lib/bus'
import { md5 } from '../lib/md5'
import type { Track } from '../lib/types'
import { beforeEnd, current, duration, extend, pause, player, position } from '../player/player'
import { toast } from '../state/toast'

type Text = { pt: string; en: string }

export interface Field {
  key: string
  label: Text
  type: 'number' | 'text' | 'secret'
  min?: number
  max?: number
}

export interface Context {
  config: () => Record<string, unknown>
  save: (patch: Record<string, unknown>) => void
}

export interface BuiltIn {
  id: string
  name: Text
  about: Text
  on: boolean
  desktop?: boolean
  config?: Record<string, unknown>
  fields?: Field[]
  action?: { label: Text; run: (context: Context) => Promise<void> }
  start?: (context: Context) => () => void
}

const notify = (track: Track) =>
  new Notification(track.title, { body: track.artist, icon: track.artwork ?? '/icon.svg', silent: true, tag: 'xmrsc' })

const lastfm = async (context: Context, method: string, params: Record<string, string>, write = false) => {
  const { key, secret, session } = context.config() as Record<string, string>
  const signed: Record<string, string> = { ...params, method, api_key: key ?? '', ...(write && session ? { sk: session } : {}) }
  const plain = Object.keys(signed).sort().map((name) => name + signed[name]).join('')
  const body = new URLSearchParams({ ...signed, api_sig: md5(plain + secret), format: 'json' })
  const response = await fetch('https://ws.audioscrobbler.com/2.0/', { method: 'POST', body })
  const answer = (await response.json()) as { error?: number; message?: string; token?: string; session?: { key: string; name: string } }
  if (answer.error) throw new Error(answer.message)
  return answer
}

export const BUILT_IN: BuiltIn[] = [
  {
    id: 'play-anything',
    name: { pt: 'Toca Tudo', en: 'Play Anything' },
    about: {
      pt: 'Música bloqueada no seu país ou presa no Go+? Toca a mesma gravação, completa, a partir de outra fonte.',
      en: 'Song blocked in your country or locked behind Go+? Plays the same recording, in full, from another source.'
    },
    on: true
  },
  {
    id: 'radio',
    name: { pt: 'Rádio sem fim', en: 'Endless radio' },
    about: { pt: 'Quando a fila acaba, continua com músicas parecidas.', en: 'When the queue ends, keeps going with similar songs.' },
    on: true,
    start() {
      beforeEnd.fill = async () => {
        const track = current()
        if (!track) return
        const known = new Set(player.queue.tracks.map((other) => other.id))
        extend((await api.related({ ...track })).filter((other) => !known.has(other.id)).slice(0, 15))
      }
      return () => void (beforeEnd.fill = null)
    }
  },
  {
    id: 'sleep-timer',
    name: { pt: 'Timer de sono', en: 'Sleep timer' },
    about: { pt: 'Pausa sozinho depois de um tempo. A contagem começa ao ligar.', en: 'Pauses by itself after a while. Counts from when you turn it on.' },
    on: false,
    config: { minutes: 30 },
    fields: [{ key: 'minutes', label: { pt: 'Minutos', en: 'Minutes' }, type: 'number', min: 1, max: 480 }],
    start(context) {
      const timer = setTimeout(pause, (Number(context.config().minutes) || 30) * 60_000)
      return () => clearTimeout(timer)
    }
  },
  {
    id: 'notifications',
    name: { pt: 'Avisar a música', en: 'Song notices' },
    about: { pt: 'Notificação a cada troca de música, quando o app não está em foco.', en: 'A notification on each song change while the app is in the background.' },
    on: false,
    start() {
      if (Notification.permission === 'default') void Notification.requestPermission()
      return on('track', (track) => {
        if (track && document.hidden && Notification.permission === 'granted') notify(track)
      })
    }
  },
  {
    id: 'lastfm',
    name: { pt: 'Last.fm', en: 'Last.fm' },
    about: {
      pt: 'Registra o que você ouve. Crie uma chave grátis em last.fm/api, cole aqui e conecte.',
      en: 'Scrobbles what you play. Create a free key at last.fm/api, paste it here and connect.'
    },
    on: false,
    config: { key: '', secret: '', session: '', user: '' },
    fields: [
      { key: 'key', label: { pt: 'Chave da API', en: 'API key' }, type: 'text' },
      { key: 'secret', label: { pt: 'Segredo', en: 'Secret' }, type: 'secret' }
    ],
    action: {
      label: { pt: 'Conectar', en: 'Connect' },
      async run(context) {
        // Opened before any request so popup blockers see the click.
        const tab = window.open('about:blank', '_blank')
        try {
          const { token } = await lastfm(context, 'auth.getToken', {})
          const page = `https://www.last.fm/api/auth/?api_key=${context.config().key}&token=${token}`
          if (tab) tab.location.href = page
          else window.open(page, '_blank', 'noopener')
          for (let i = 0; i < 40; i++) {
            await new Promise((resolve) => setTimeout(resolve, 3000))
            const answer = await lastfm(context, 'auth.getSession', { token: token! }).catch(() => null)
            if (!answer?.session) continue
            context.save({ session: answer.session.key, user: answer.session.name })
            return toast(`Last.fm: ${answer.session.name}`)
          }
        } catch (error) {
          tab?.close()
          toast(`Last.fm: ${(error as Error).message}`)
        }
      }
    },
    start(context) {
      let started = 0
      let sent = false
      const ready = () => Boolean(context.config().session)
      const details = (track: Track) => ({ artist: track.artist, track: track.title })
      const report = (error: Error) => console.warn('Last.fm:', error.message)
      const stops = [
        on('track', (track) => {
          started = Math.floor(Date.now() / 1000)
          sent = false
          if (track && ready()) lastfm(context, 'track.updateNowPlaying', details(track), true).catch(report)
        }),
        on('progress', ({ position, duration }) => {
          const track = current()
          // Last.fm's own rule: half the song or four minutes, songs over 30 s.
          if (sent || !track || !ready() || duration < 30 || position < Math.min(duration / 2, 240)) return
          sent = true
          lastfm(context, 'track.scrobble', { ...details(track), timestamp: String(started) }, true).catch(report)
        })
      ]
      return () => stops.forEach((stop) => stop())
    }
  },
  {
    id: 'discord',
    name: { pt: 'Discord', en: 'Discord' },
    about: { pt: 'Mostra no seu perfil o que está tocando.', en: 'Shows what is playing on your profile.' },
    on: true,
    desktop: true,
    start() {
      const update = () => {
        const track = current()
        const value =
          track && player.playing
            ? { title: track.title, artist: track.artist, artwork: track.artwork, url: track.url, position: position(), duration: duration() }
            : null
        api.presence(value).catch(() => {})
      }
      const stops = [on('track', update), on('state', update)]
      return () => {
        stops.forEach((stop) => stop())
        api.presence(null).catch(() => {})
      }
    }
  }
]
