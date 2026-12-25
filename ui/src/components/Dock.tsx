import { Show } from 'solid-js'
import { ListMusic, MicVocal, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-solid'
import { sourceName, t } from '../lib/i18n'
import type { Track } from '../lib/types'
import { clock } from '../lib/util'
import { current, cycleRepeat, duration, next, player, position, previous, seek, setVolume, toggle, toggleMute, toggleShuffle } from '../player/player'
import { nowOpen, openMenu, setNowOpen, setNowTab } from '../state/overlay'
import { Cover } from './Cover'
import { Slider } from './Slider'
import { ArtistLink, LikeButton } from './TrackList'

export const PlayButton = () => (
  <button class="play" classList={{ busy: player.loading }} aria-label={t(player.playing ? 'pause' : 'play')} onClick={toggle}>
    <Show when={player.playing || player.loading} fallback={<Play class="solid" />}>
      <Pause class="solid" />
    </Show>
  </button>
)

export const Transport = () => (
  <div class="transport">
    <button class="icon wide" classList={{ on: player.queue.shuffle }} aria-pressed={player.queue.shuffle} aria-label={t('shuffle')} onClick={toggleShuffle}>
      <Shuffle />
    </button>
    <button class="icon wide" aria-label={t('previous')} onClick={previous}>
      <SkipBack class="solid" />
    </button>
    <PlayButton />
    <button class="icon" aria-label={t('next')} onClick={next}>
      <SkipForward class="solid" />
    </button>
    <button class="icon wide" classList={{ on: player.queue.repeat !== 'off' }} aria-pressed={player.queue.repeat !== 'off'} aria-label={t('repeat')} onClick={cycleRepeat}>
      <Show when={player.queue.repeat === 'one'} fallback={<Repeat />}>
        <Repeat1 />
      </Show>
    </button>
  </div>
)

export const Seek = () => (
  <div class="seek">
    <span class="time">{clock(position())}</span>
    <Slider lazy value={position()} max={duration()} step={1} label={t('progress')} text={`${clock(position())} / ${clock(duration())}`} onChange={seek} />
    <span class="time">{clock(duration())}</span>
  </div>
)

/** Says where the sound comes from when it is not the original. */
export const Origin = () => (
  <Show when={player.playback}>
    {(playback) => (
      <>
        <Show when={playback().matched}>
          <span class="origin" title={t('viaHint')}>
            {t('via', { source: sourceName[playback().via.source] })}
          </span>
        </Show>
        <Show when={playback().preview}>
          <span class="origin" title={t('previewHint')}>
            {t('preview')}
          </span>
        </Show>
      </>
    )}
  </Show>
)

function Body(props: { track: Track }) {
  const open = (tab: 'lyrics' | 'queue') => {
    setNowTab(tab)
    setNowOpen(true)
  }
  return (
    <aside class="dock" aria-label="Player" onContextMenu={(event) => openMenu(event, props.track)}>
      <div class="dock-track">
        <button class="dock-cover" aria-label={t('openPlayer')} onClick={() => setNowOpen(true)}>
          <Cover src={props.track.artwork} class={nowOpen() ? '' : 'traveller'} />
        </button>
        <div class="row-text">
          <span class="row-title">{props.track.title}</span>
          <span class="row-artist">
            <ArtistLink track={props.track} />
            <Origin />
          </span>
        </div>
        <LikeButton track={props.track} />
      </div>
      <div class="dock-center">
        <Transport />
        <Seek />
      </div>
      <div class="dock-side">
        <button class="icon" aria-label={t('lyrics')} onClick={() => open('lyrics')}>
          <MicVocal />
        </button>
        <button class="icon" aria-label={t('queue')} onClick={() => open('queue')}>
          <ListMusic />
        </button>
        <button class="icon" aria-label={t('mute')} aria-pressed={player.muted} onClick={toggleMute}>
          <Show when={player.muted || player.volume === 0} fallback={<Volume2 />}>
            <VolumeX />
          </Show>
        </button>
        <Slider value={player.muted ? 0 : player.volume} max={1} step={0.01} label={t('volume')} text={`${Math.round(player.volume * 100)}%`} onChange={setVolume} />
      </div>
    </aside>
  )
}

export const Dock = () => <Show when={current()}>{(track) => <Body track={track()} />}</Show>
