import { For, type JSX, Show, createResource, createSignal } from 'solid-js'
import { Play, Shuffle } from 'lucide-solid'
import { Cover } from '../components/Cover'
import { CollectionCard, Empty, Link, Loaded, Shelf } from '../components/parts'
import { TrackList } from '../components/TrackList'
import { api } from '../lib/api'
import { compact, countSongs, sourceName, t } from '../lib/i18n'
import type { Track } from '../lib/types'
import { shuffled } from '../lib/util'
import { playTracks } from '../player/player'
import { clearHistory, createPlaylist, deletePlaylist, library, moveInPlaylist, removeFromPlaylist, renamePlaylist } from '../state/library'
import { setDialog } from '../state/overlay'
import { go, links } from '../state/router'
import { toast } from '../state/toast'

function Header(props: { title: string; sub: string; artwork?: string | null; round?: boolean; tracks: readonly Track[]; children?: JSX.Element }) {
  return (
    <header class="hero">
      <Show when={props.artwork !== undefined}>
        <Cover src={props.artwork ?? null} size="large" round={props.round} />
      </Show>
      <div>
        <h1>{props.title}</h1>
        <p class="dim">{props.sub}</p>
        <div class="actions">
          <Show when={props.tracks.length}>
            <button class="button" onClick={() => playTracks(props.tracks)}>
              <Play class="solid" /> {t('play')}
            </button>
            <button class="button quiet" onClick={() => playTracks(shuffled(props.tracks))}>
              <Shuffle /> {t('shuffle')}
            </button>
          </Show>
          {props.children}
        </div>
      </div>
    </header>
  )
}

export function CollectionView(props: { id: string }) {
  const [data, { refetch }] = createResource(() => props.id, api.collection)
  return (
    <Loaded from={data} retry={refetch}>
      {(item) => (
        <>
          <Header
            title={item.title}
            sub={[...new Set([item.subtitle, sourceName[item.source], countSongs(item.tracks?.length ?? 0)])].filter(Boolean).join(' · ')}
            artwork={item.artwork}
            tracks={item.tracks ?? []}
          >
            <button class="button quiet" onClick={() => (createPlaylist(item.title, item.tracks), toast(t('saved')))}>
              {t('savePlaylist')}
            </button>
          </Header>
          <TrackList tracks={item.tracks ?? []} />
        </>
      )}
    </Loaded>
  )
}

export function ArtistView(props: { id: string }) {
  const [data, { refetch }] = createResource(() => props.id, api.artist)
  return (
    <Loaded from={data} retry={refetch}>
      {(item) => (
        <>
          <Header
            title={item.name}
            sub={[sourceName[item.source], item.followers ? t('followers', { n: compact(item.followers) }) : ''].filter(Boolean).join(' · ')}
            artwork={item.artwork}
            round
            tracks={item.tracks ?? []}
          />
          <TrackList tracks={item.tracks ?? []} />
          <Show when={item.collections?.length}>
            <Shelf title={t('albums')}>
              <For each={item.collections}>{(entry) => <CollectionCard item={entry} />}</For>
            </Shelf>
          </Show>
        </>
      )}
    </Loaded>
  )
}

export function PlaylistView(props: { id: string }) {
  const playlist = () => library.playlists.find((entry) => entry.id === props.id)
  return (
    <Show when={playlist()} fallback={<NotFound />}>
      {(list) => (
        <>
          <Header title={list().name} sub={countSongs(list().tracks.length)} artwork={list().tracks[0]?.artwork ?? null} tracks={list().tracks}>
            <button
              class="button quiet"
              onClick={() =>
                setDialog({
                  title: t('rename'),
                  field: { label: t('playlistName'), value: list().name },
                  confirm: t('save'),
                  run: (name) => renamePlaylist(props.id, name)
                })
              }
            >
              {t('rename')}
            </button>
            <button
              class="button quiet"
              onClick={() =>
                setDialog({
                  title: t('deleteAsk', { name: list().name }),
                  confirm: t('delete'),
                  danger: true,
                  run: () => (go('/library/playlists', true), deletePlaylist(props.id))
                })
              }
            >
              {t('delete')}
            </button>
          </Header>
          <Show when={list().tracks.length} fallback={<Empty title={t('emptyPlaylist')} hint={t('emptyPlaylistHint')} />}>
            <TrackList
              tracks={list().tracks}
              extra={(track, index) => [
                ...(index > 0 ? [{ label: t('moveUp'), run: () => moveInPlaylist(props.id, index, index - 1) }] : []),
                ...(index < list().tracks.length - 1 ? [{ label: t('moveDown'), run: () => moveInPlaylist(props.id, index, index + 1) }] : []),
                { label: t('remove'), run: () => removeFromPlaylist(props.id, track.id) }
              ]}
            />
          </Show>
        </>
      )}
    </Show>
  )
}

export const askNewPlaylist = () =>
  setDialog({
    title: t('newPlaylist'),
    field: { label: t('playlistName'), value: '' },
    confirm: t('create'),
    run: (name) => go(links.playlist(createPlaylist(name)))
  })

const TABS = ['liked', 'playlists', 'history'] as const

export function LibraryView(props: { tab: string }) {
  const tab = () => TABS.find((name) => name === props.tab) ?? 'liked'
  const [shown, setShown] = createSignal(100)
  return (
    <>
      <div class="tabs">
        <For each={TABS}>{(name) => <Link to={`/library/${name}`} current={tab() === name}>{t(name)}</Link>}</For>
      </div>
      <Show when={tab() === 'liked'}>
        <Show when={library.liked.length} fallback={<Empty title={t('noLiked')} hint={t('noLikedHint')} />}>
          <Header title={t('liked')} sub={countSongs(library.liked.length)} tracks={library.liked} />
          <TrackList tracks={library.liked} />
        </Show>
      </Show>
      <Show when={tab() === 'playlists'}>
        <div class="actions">
          <button class="button" onClick={askNewPlaylist}>
            {t('newPlaylist')}
          </button>
        </div>
        <Show when={library.playlists.length} fallback={<Empty title={t('noPlaylists')} hint={t('noPlaylistsHint')} />}>
          <div class="grid">
            <For each={library.playlists}>
              {(playlist) => (
                <Link to={links.playlist(playlist.id)} class="card">
                  <Cover src={playlist.tracks[0]?.artwork ?? null} size="large" />
                  <span class="card-title">{playlist.name}</span>
                  <span class="card-sub">{countSongs(playlist.tracks.length)}</span>
                </Link>
              )}
            </For>
          </div>
        </Show>
      </Show>
      <Show when={tab() === 'history'}>
        <Show when={library.history.length} fallback={<Empty title={t('noHistory')} />}>
          <div class="actions">
            <button class="button quiet" onClick={() => setDialog({ title: `${t('clearHistory')}?`, confirm: t('clearHistory'), danger: true, run: clearHistory })}>
              {t('clearHistory')}
            </button>
          </div>
          <TrackList tracks={library.history.slice(0, shown()).map((entry) => entry.track)} />
          <Show when={library.history.length > shown()}>
            <button class="button quiet" onClick={() => setShown((n) => n + 100)}>
              {t('more')}
            </button>
          </Show>
        </Show>
      </Show>
    </>
  )
}

export const NotFound = () => (
  <Empty title={t('notFound')}>
    <Link to="/" class="button">
      {t('back')}
    </Link>
  </Empty>
)
