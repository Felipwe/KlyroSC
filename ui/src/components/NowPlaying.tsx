import { For, Match, Show, Switch, createEffect, createMemo, createResource, onCleanup, onMount } from 'solid-js'
import { ChevronDown } from 'lucide-solid'
import { api } from '../lib/api'
import { t } from '../lib/i18n'
import type { Lyrics as LyricsData, Track } from '../lib/types'
import { current, jump, moveInQueue, player, position, removeFromQueue, seek } from '../player/player'
import { nowTab, setNowOpen, setNowTab } from '../state/overlay'
import { Cover } from './Cover'
import { Origin, Seek, Transport } from './Dock'
import { Empty } from './parts'
import { ArtistLink, LikeButton, TrackRow } from './TrackList'

function Lyrics(props: { track: Track }) {
  const [lyrics] = createResource(
    () => props.track.id,
    () => api.lyrics({ ...props.track }).catch((): LyricsData => ({ synced: [], plain: null }))
  )
  const line = createMemo(() => (lyrics.latest?.synced ?? []).findLastIndex((entry) => entry.time <= position() + 0.25))
  let list: HTMLDivElement | undefined
  createEffect(() => {
    const active = list?.children[line()] as HTMLElement | undefined
    if (active && list) list.parentElement!.scrollTo({ top: active.offsetTop - list.parentElement!.clientHeight / 2.6, behavior: 'smooth' })
  })
  return (
    <Switch fallback={<Empty title={t('noLyrics')} />}>
      <Match when={lyrics.loading}>
        <div class="lyrics ghost" aria-hidden="true">
          <For each={[70, 52, 84, 60, 40]}>{(width) => <i style={{ width: `${width}%` }} />}</For>
        </div>
      </Match>
      <Match when={lyrics()?.synced.length}>
        <div class="lyrics" ref={list}>
          <For each={lyrics()!.synced}>
            {(entry, index) => (
              <button classList={{ sung: index() < line(), singing: index() === line() }} onClick={() => seek(entry.time)}>
                {entry.text || '♪'}
              </button>
            )}
          </For>
        </div>
      </Match>
      <Match when={lyrics()?.plain}>
        <p class="lyrics plain">{lyrics()!.plain}</p>
      </Match>
    </Switch>
  )
}

function Queue() {
  const first = () => player.queue.index + 1
  const items = () => player.queue.tracks.slice(first())
  return (
    <Show when={items().length} fallback={<Empty title={t('emptyQueue')} hint={t('emptyQueueHint')} />}>
      <ul class="tracks">
        <For each={items()}>
          {(track, index) => {
            const at = () => first() + index()
            return (
              <TrackRow
                track={track}
                onPlay={() => jump(at())}
                extra={[
                  { label: t('moveUp'), run: () => moveInQueue(at(), at() - 1) },
                  { label: t('moveDown'), run: () => moveInQueue(at(), at() + 1) },
                  { label: t('remove'), run: () => removeFromQueue(at()) }
                ]}
              />
            )
          }}
        </For>
      </ul>
    </Show>
  )
}

export function NowPlaying() {
  let panel!: HTMLDivElement
  let slot!: HTMLDivElement
  onMount(() => {
    const before = document.activeElement as HTMLElement | null
    panel.focus()
    // The YouTube frame cannot be moved in the page without reloading, so it follows this slot.
    const place = () => {
      const box = slot.getBoundingClientRect()
      const root = document.documentElement.style
      root.setProperty('--slot-x', `${box.left}px`)
      root.setProperty('--slot-y', `${box.top}px`)
      root.setProperty('--slot-w', `${box.width}px`)
      root.setProperty('--slot-h', `${box.height}px`)
    }
    const observer = new ResizeObserver(place)
    observer.observe(slot)
    observer.observe(panel)
    onCleanup(() => {
      observer.disconnect()
      before?.focus()
    })
  })
  return (
    <div class="now" ref={panel} tabindex="-1" role="dialog" aria-modal="true" aria-label="Player">
      <Show when={current()}>
        {(track) => (
          <>
            <div class="now-wash" style={{ 'background-image': track().artwork ? `url("${track().artwork}")` : 'none' }} />
            <button class="icon now-close" aria-label={t('close')} onClick={() => setNowOpen(false)}>
              <ChevronDown />
            </button>
            <div class="now-main">
              <div ref={slot} class="now-slot">
                <Cover src={track().artwork} size="large" class="traveller" />
              </div>
              <div class="now-title">
                <div>
                  <h1>{track().title}</h1>
                  <p onClick={(event) => event.target instanceof HTMLAnchorElement && setNowOpen(false)}>
                    <ArtistLink track={track()} />
                    <Origin />
                  </p>
                </div>
                <LikeButton track={track()} />
              </div>
              <Seek />
              <Transport />
            </div>
            <div class="now-side">
              <div class="tabs" role="tablist">
                <For each={['lyrics', 'queue'] as const}>
                  {(tab) => (
                    <button role="tab" aria-selected={nowTab() === tab} onClick={() => setNowTab(tab)}>
                      {t(tab)}
                    </button>
                  )}
                </For>
              </div>
              <div class="now-scroll">
                <Show when={nowTab() === 'lyrics'} fallback={<Queue />}>
                  <Lyrics track={track()} />
                </Show>
              </div>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}

