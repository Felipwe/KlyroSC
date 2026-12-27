import { For, Show, createSignal, onCleanup } from 'solid-js'
import { Heart, MoreHorizontal, Play } from 'lucide-solid'
import { sourceName, t } from '../lib/i18n'
import type { Track } from '../lib/types'
import { clock } from '../lib/util'
import { current, playTracks, player, toggle } from '../player/player'
import { isLiked, toggleLike } from '../state/library'
import { type MenuAction, openMenu } from '../state/overlay'
import { links, go } from '../state/router'
import { Cover } from './Cover'

export const Bars = () => (
  <span class="bars" classList={{ still: !player.playing }} aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
)

export function LikeButton(props: { track: Track }) {
  const liked = () => isLiked(props.track.id)
  return (
    <button
      class="icon like"
      classList={{ on: liked() }}
      aria-pressed={liked()}
      aria-label={t(liked() ? 'unlike' : 'like')}
      onClick={(event) => (event.stopPropagation(), toggleLike(props.track))}
    >
      <Heart />
    </button>
  )
}

export function TrackRow(props: {
  track: Track
  onPlay: () => void
  rank?: number
  extra?: MenuAction[]
}) {
  const active = () => current()?.id === props.track.id
  return (
    <li class="row" classList={{ active: active() }} onContextMenu={(event) => openMenu(event, props.track, props.extra)}>
      <Show when={props.rank}>
        <span class="rank">{props.rank}</span>
      </Show>
      <button class="row-main" onClick={() => (active() ? toggle() : props.onPlay())}>
        <span class="row-cover">
          <Cover src={props.track.artwork} />
          <span class="row-state">
            <Show when={active()} fallback={<Play class="solid" />}>
              <Bars />
            </Show>
          </span>
        </span>
        <span class="row-text">
          <span class="row-title">{props.track.title}</span>
          <span class="row-artist">{props.track.artist}</span>
        </span>
      </button>
      <Show when={props.track.source !== 'catalog'}>
        <span class="source" data-source={props.track.source}>
          {sourceName[props.track.source]}
        </span>
      </Show>
      <LikeButton track={props.track} />
      <span class="time">{props.track.duration ? clock(props.track.duration) : ''}</span>
      <button class="icon" aria-label={t('more')} onClick={(event) => openMenu(event, props.track, props.extra)}>
        <MoreHorizontal />
      </button>
    </li>
  )
}

/** Rows added at a time: a library with thousands of songs would take seconds to draw at once. */
const PAGE = 100

export function TrackList(props: {
  tracks: readonly Track[]
  ranked?: boolean
  extra?: (track: Track, index: number) => MenuAction[]
}) {
  const [shown, setShown] = createSignal(PAGE)
  const grow = (end: HTMLElement) => {
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setShown((n) => n + PAGE), { rootMargin: '800px' })
    observer.observe(end)
    onCleanup(() => observer.disconnect())
  }
  return (
    <>
      <ul class="tracks" classList={{ ranked: props.ranked }}>
        <For each={props.tracks.slice(0, shown())}>
          {(track, index) => (
            <TrackRow
              track={track}
              rank={props.ranked ? index() + 1 : undefined}
              extra={props.extra?.(track, index())}
              onPlay={() => playTracks(props.tracks, index())}
            />
          )}
        </For>
      </ul>
      {/* Keyed by the count: an observer only speaks when something changes. */}
      <Show when={props.tracks.length > shown() && shown()} keyed>
        <div ref={grow} />
      </Show>
    </>
  )
}

export const ArtistLink = (props: { track: Track }) => (
  <Show when={props.track.artistId} fallback={<span>{props.track.artist}</span>}>
    {(id) => (
      <a href={links.artist(id())} onClick={(event) => (event.preventDefault(), event.stopPropagation(), go(links.artist(id())))}>
        {props.track.artist}
      </a>
    )}
  </Show>
)
