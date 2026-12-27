import { For, Show, createEffect, createResource, createSignal, untrack } from 'solid-js'
import { ArtistCard, CollectionCard, Empty, Loaded, Shelf } from '../components/parts'
import { TrackList } from '../components/TrackList'
import { api } from '../lib/api'
import { sourceName, t } from '../lib/i18n'
import type { Source } from '../lib/types'
import { playTracks } from '../player/player'
import { go, links, param } from '../state/router'

const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text.trim())
const FILTERS = [null, 'soundcloud', 'youtube', 'spotify'] as const

export function Search(props: { spotify: boolean }) {
  const query = () => param('q')
  const [source, setSource] = createSignal<Source | null>(null)
  const blocked = () => source() === 'spotify' && !props.spotify

  const [results, { refetch }] = createResource(
    () => (query() && !blocked() ? { q: query(), source: source() } : null),
    async ({ q, source }) => {
      if (!isLink(q)) return api.search(q, source)
      const opened = await api.open(q)
      if (opened.kind === 'track') return { tracks: [opened.item], collections: [], artists: [], failed: [], link: true }
      go(opened.kind === 'artist' ? links.artist(opened.item.id) : links.collection(opened.item.id), true)
      return { tracks: [], collections: [], artists: [], failed: [], link: true }
    }
  )
  createEffect(() => {
    const found = results.state === 'ready' ? results() : null
    // Coming back to this page must not play the link again over the current queue.
    if (!found || !('link' in found) || !found.tracks[0] || history.state === 'played') return
    history.replaceState('played', '')
    // Untracked: the player reads its own state, and this must run once per link.
    untrack(() => playTracks(found.tracks))
  })

  return (
    <>
      <div class="tabs" role="tablist">
        <For each={FILTERS}>
          {(filter) => (
            <button role="tab" aria-selected={source() === filter} onClick={() => setSource(filter)}>
              {filter ? sourceName[filter] : t('all')}
            </button>
          )}
        </For>
      </div>
      <Show when={!blocked()} fallback={<Empty title={t('spotifyOff')} hint={t('spotifyOffHint')} />}>
        <Show when={query()} fallback={<Empty title={t('searchEmpty')} hint={t('searchEmptyHint')} />}>
          <Loaded from={results} retry={refetch}>
            {(found) => (
              <>
                <For each={found.failed}>{(failed) => <p class="notice">{t('sourceFailed', { source: sourceName[failed] })}</p>}</For>
                <Show
                  when={found.tracks.length || found.collections.length || found.artists.length}
                  fallback={<Empty title={t('nothing', { q: query() })} hint={t('nothingHint')} />}
                >
                  <Show when={found.artists.length}>
                    <Shelf title={t('artists')}>
                      <For each={found.artists}>{(item) => <ArtistCard item={item} />}</For>
                    </Shelf>
                  </Show>
                  <Show when={found.tracks.length}>
                    <section>
                      <h2>{t('songs')}</h2>
                      <TrackList tracks={found.tracks} />
                    </section>
                  </Show>
                  <Show when={found.collections.length}>
                    <Shelf title={t('albums')}>
                      <For each={found.collections}>{(item) => <CollectionCard item={item} />}</For>
                    </Shelf>
                  </Show>
                </Show>
              </>
            )}
          </Loaded>
        </Show>
      </Show>
    </>
  )
}
