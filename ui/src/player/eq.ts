import { createEffect, createRoot } from 'solid-js'
import { BANDS, settings } from '../state/settings'

export const PRESETS: Record<string, number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  vocal: [-2, -2, -1, 1, 3, 4, 3, 2, 0, -1],
  rock: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
  electronic: [5, 4, 1, 0, -2, 1, 0, 2, 4, 5]
}

let wired = false

/**
 * Routes the audio element through the equalizer. It is only done once the listener
 * turns it on, since the graph cannot be undone and costs battery.
 */
export function attachEqualizer(audio: HTMLAudioElement) {
  createRoot(() =>
    createEffect(() => {
      if (!settings.eqOn || wired) return
      wired = true
      const context = new AudioContext()
      const filters = BANDS.map((frequency, i) => {
        const type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking'
        return new BiquadFilterNode(context, { type, frequency, Q: 1.1 })
      })
      const headroom = new GainNode(context)
      const chain: AudioNode[] = [context.createMediaElementSource(audio), headroom, ...filters, context.destination]
      chain.reduce((from, to) => from.connect(to))
      const resume = () => void context.resume()
      audio.addEventListener('play', resume)
      resume()
      createEffect(() => {
        const gains = settings.eq.map((gain) => (settings.eqOn ? gain : 0))
        filters.forEach((filter, i) => filter.gain.setTargetAtTime(gains[i] ?? 0, context.currentTime, 0.03))
        // Leaves room for the loudest boost so it does not clip.
        headroom.gain.setTargetAtTime(10 ** (-Math.max(0, ...gains) / 20), context.currentTime, 0.03)
      })
    })
  )
}
