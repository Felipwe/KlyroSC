import type HlsType from 'hls.js'
import type { Stream } from '../lib/types'
import { attachEqualizer } from './eq'

export interface OutputEvents {
  time: (position: number, duration: number) => void
  playing: (playing: boolean) => void
  waiting: (waiting: boolean) => void
  ended: () => void
  failed: () => void
  /** The browser refused to start without a click. */
  refused: () => void
}

interface Output {
  load: (stream: Stream, at: number, play: boolean) => void
  play: () => void
  pause: () => void
  seek: (seconds: number) => void
  volume: (level: number) => void
  stop: () => void
}

function audioOutput(events: OutputEvents): Output {
  const audio = new Audio()
  audio.crossOrigin = 'anonymous'
  audio.preload = 'auto'
  attachEqualizer(audio)
  let hls: HlsType | null = null
  let active = false
  let generation = 0

  const when = (run: () => void) => () => void (active && run())
  audio.ontimeupdate = when(() => events.time(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : 0))
  audio.onplaying = when(() => (events.waiting(false), events.playing(true)))
  audio.onpause = when(() => void (audio.ended || events.playing(false)))
  audio.onwaiting = when(() => events.waiting(true))
  audio.onended = when(events.ended)
  audio.onerror = when(() => void (hls || events.failed()))

  const start = () =>
    void audio.play().catch((error: DOMException) => {
      if (active && error.name === 'NotAllowedError') events.refused()
    })

  const reset = () => {
    generation++
    hls?.destroy()
    hls = null
  }

  return {
    async load(stream, at, play) {
      if (stream.type === 'youtube') return
      reset()
      active = true
      const mine = generation
      if (stream.type === 'progressive') {
        audio.src = stream.url
      } else {
        // The file is gone when the site was updated after this page opened.
        const module = await import('hls.js/light').catch(() => null)
        if (mine !== generation) return
        if (!module) return events.failed()
        const Hls = module.default
        if (Hls.isSupported()) {
          const engine = new Hls({ maxBufferLength: 40 })
          hls = engine
          let recovered = false
          engine.on(Hls.Events.ERROR, (_, error) => {
            if (!error.fatal) return
            if (error.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
              recovered = true
              engine.recoverMediaError()
            } else if (active) events.failed()
          })
          engine.loadSource(stream.url)
          engine.attachMedia(audio)
        } else {
          audio.src = stream.url
        }
      }
      if (at > 0) audio.addEventListener('loadedmetadata', () => void (mine === generation && (audio.currentTime = at)), { once: true })
      if (play) start()
    },
    play: start,
    pause: () => audio.pause(),
    seek: (seconds) => void (audio.currentTime = seconds),
    volume: (level) => void (audio.volume = level),
    stop() {
      active = false
      reset()
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
  }
}

interface YtPlayer {
  loadVideoById: (options: { videoId: string; startSeconds: number }) => void
  cueVideoById: (options: { videoId: string; startSeconds: number }) => void
  playVideo: () => void
  pauseVideo: () => void
  stopVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  setVolume: (level: number) => void
  unMute: () => void
  getCurrentTime: () => number
  getDuration: () => number
}

interface YtApi {
  Player: new (element: HTMLElement, options: unknown) => YtPlayer
}

declare global {
  interface Window {
    YT?: YtApi
    onYouTubeIframeAPIReady?: () => void
  }
}

let youtubeApi: Promise<YtApi> | null = null

const loadYouTube = () =>
  (youtubeApi ??= new Promise<YtApi>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const script = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' })
    script.onerror = () => {
      youtubeApi = null
      script.remove()
      reject(new Error('YouTube player unavailable'))
    }
    document.head.append(script)
  }))

/** Plays through the official embed, mounted in `#video`. */
function youtubeOutput(events: OutputEvents): Output {
  let player: Promise<YtPlayer> | null = null
  let level = 1
  let active = false
  let generation = 0
  let ticker: ReturnType<typeof setInterval> | undefined

  const create = async (): Promise<YtPlayer> => {
    const api = await loadYouTube()
    const mount = document.createElement('div')
    document.getElementById('video')!.replaceChildren(mount)
    return new Promise((resolve) => {
      const instance: YtPlayer = new api.Player(mount, {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => resolve(instance),
          onError: () => active && events.failed(),
          onAutoplayBlocked: () => active && events.refused(),
          onStateChange: ({ data }: { data: number }) => {
            if (!active) return
            if (data === 1) {
              events.waiting(false)
              events.playing(true)
            } else if (data === 2) events.playing(false)
            else if (data === 3) events.waiting(true)
            else if (data === 0) events.ended()
          }
        }
      })
    })
  }

  const use = (run: (instance: YtPlayer) => void) => {
    const mine = generation
    player?.then((instance) => mine === generation && active && run(instance)).catch(() => {})
  }

  return {
    load(stream, at, play) {
      if (stream.type !== 'youtube') return
      generation++
      active = true
      player ??= create()
      player.catch(() => {
        player = null
        if (active) events.failed()
      })
      use((instance) => {
        instance.setVolume(level * 100)
        instance.unMute()
        instance[play ? 'loadVideoById' : 'cueVideoById']({ videoId: stream.id, startSeconds: at })
      })
      clearInterval(ticker)
      ticker = setInterval(() => use((instance) => events.time(instance.getCurrentTime() || 0, instance.getDuration() || 0)), 250)
    },
    play: () => use((instance) => instance.playVideo()),
    pause: () => use((instance) => instance.pauseVideo()),
    seek: (seconds) => use((instance) => instance.seekTo(seconds, true)),
    volume(next) {
      level = next
      use((instance) => instance.setVolume(next * 100))
    },
    stop() {
      active = false
      generation++
      player?.then((instance) => void (active || instance.stopVideo())).catch(() => {})
      clearInterval(ticker)
    }
  }
}

/** One player over both outputs: only the one in use makes sound or reports events. */
export function createOutput(events: OutputEvents) {
  const audio = audioOutput(events)
  const video = youtubeOutput(events)
  let current: Output | null = null
  return {
    load(stream: Stream, at: number, play: boolean) {
      const next = stream.type === 'youtube' ? video : audio
      if (current && current !== next) current.stop()
      current = next
      next.load(stream, at, play)
    },
    play: () => current?.play(),
    pause: () => current?.pause(),
    seek: (seconds: number) => current?.seek(seconds),
    stop: () => (current?.stop(), (current = null)),
    volume(level: number) {
      audio.volume(level)
      video.volume(level)
    }
  }
}
