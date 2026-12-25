import { For, Show, createResource } from 'solid-js'
import { CollectionCard, Loaded, Shelf } from '../components/parts'
import { TrackList, TrackRow } from '../components/TrackList'
import { api } from '../lib/api'
import { countryName, t } from '../lib/i18n'
import { playTracks } from '../player/player'
import { library } from '../state/library'
import { settings } from '../state/settings'

export function Home() {
  const [sections, { refetch }] = createResource(() => settings.country, api.home)
  // Frozen on arrival: rows should not jump while they are being clicked.
  const recent = library.history.slice(0, 6).map((entry) => entry.track)
  return (
    <>
      <Show when={recent.length}>
        <section>
          <h2>{t('recent')}</h2>
          <ul class="tracks tiles">
            <For each={recent}>{(track, index) => <TrackRow track={track} onPlay={() => playTracks(recent, index())} />}</For>
          </ul>
        </section>
      </Show>
      <Loaded from={sections} retry={refetch}>
        {(all) => (
          <For each={all}>
            {(section) => (
              <Show
                when={section.tracks.length}
                fallback={
                  <Shelf title={section.title}>
                    <For each={section.collections}>{(item) => <CollectionCard item={item} />}</For>
                  </Shelf>
                }
              >
                <section>
                  <h2>{section.key === 'charts' ? t('charts', { country: countryName(settings.country) }) : section.title}</h2>
                  <div class="chart">
                    <TrackList tracks={section.tracks} ranked />
                  </div>
                </section>
              </Show>
            )}
          </For>
        )}
      </Loaded>
    </>
  )
}
