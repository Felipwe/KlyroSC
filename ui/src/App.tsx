import { For, Match, Show, Switch, createEffect, createResource, createSignal, onCleanup, onMount } from 'solid-js'
import { Blocks, House, Library, Plus, Search as SearchIcon, SlidersHorizontal, Users, X } from 'lucide-solid'
import { Mark } from './components/Cover'
import { Dock } from './components/Dock'
import { JamPanel } from './components/JamPanel'
import { NowPlaying } from './components/NowPlaying'
import { Overlays } from './components/overlays'
import { Link } from './components/parts'
import { api } from './lib/api'
import { t } from './lib/i18n'
import { current, next, player, position, previous, seek, setVolume, toggle, toggleMute } from './player/player'
import { startPlugins } from './plugins/manager'
import { joinJam, setJamHome, status } from './state/jam'
import { library } from './state/library'
import { jamOpen, menu, nowOpen, setJamOpen, setMenu, setNowOpen } from './state/overlay'
import { go, links, param, path, segments } from './state/router'
import { setSettings, settings } from './state/settings'
import { Home } from './views/Home'
import { ArtistView, CollectionView, LibraryView, NotFound, PlaylistView, askNewPlaylist } from './views/Lists'
import { PluginsView } from './views/Plugins'
import { Search } from './views/Search'
import { SettingsView } from './views/Settings'

const NAV = [
  { to: '/', key: 'home', icon: House },
  { to: '/search', key: 'search', icon: SearchIcon },
  { to: '/library/liked', key: 'library', icon: Library },
  { to: '/plugins', key: 'plugins', icon: Blocks },
  { to: '/settings', key: 'settings', icon: SlidersHorizontal }
] as const

function SearchBox() {
  const [text, setText] = createSignal(param('q'))
  createEffect(() => setText(param('q')))
  let input!: HTMLInputElement
  const submit = () => {
    const q = text().trim()
    if (q) go(links.search(q), path() === '/search')
  }
  return (
    <form class="search" role="search" onSubmit={(event) => (event.preventDefault(), input.blur(), submit())}>
      <SearchIcon />
      <input
        ref={input}
        id="search"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        placeholder={t('searchHint')}
        aria-label={t('searchHint')}
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        onPaste={() => setTimeout(() => /^https:\/\/\S+$/.test(text().trim()) && submit())}
      />
    </form>
  )
}

function shortcuts(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (event.key === 'Escape') {
    if (menu()) setMenu(null)
    else if (nowOpen()) setNowOpen(false)
    else if (jamOpen()) setJamOpen(false)
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || target.matches('input, select, textarea') || document.querySelector('dialog[open]')) return
  if (event.key === '/') {
    event.preventDefault()
    setNowOpen(false)
    document.getElementById('search')?.focus()
    return
  }
  // Space on a focused button already means "press it".
  if (!current() || (event.key === ' ' && target.matches('button, a'))) return
  const actions: Record<string, () => void> = {
    ' ': toggle,
    ArrowRight: () => (event.shiftKey ? next() : seek(position() + 5)),
    ArrowLeft: () => (event.shiftKey ? previous() : seek(position() - 5)),
    ArrowUp: () => setVolume(player.volume + 0.05),
    ArrowDown: () => setVolume(player.volume - 0.05),
    m: toggleMute,
    f: () => setNowOpen(!nowOpen())
  }
  const action = actions[event.key]
  if (!action) return
  event.preventDefault()
  action()
}

export function App() {
  const [config] = createResource(() => api.config().catch(() => ({ version: '', build: '', desktop: false, jamServer: null, spotifySearch: false })))
  let started = false
  createEffect(() => {
    const ready = config()
    if (!ready || started) return
    started = true
    setJamHome(ready.jamServer)
    startPlugins(ready.desktop)
  })
  onMount(() => {
    addEventListener('keydown', shortcuts)
    onCleanup(() => removeEventListener('keydown', shortcuts))
    if (segments()[0] === 'jam' && segments()[1]) {
      joinJam(segments()[1]!)
      setJamOpen(true)
      go('/', true)
    }
  })
  const page = () => segments()[0] ?? ''
  const onVideo = () => player.playback?.stream.type === 'youtube'

  return (
    <div class="app" classList={{ docked: !!current() }}>
      <nav class="side" aria-label="XmrSC">
        <Link to="/" class="logo">
          <Mark /> XmrSC
        </Link>
        <div class="nav">
          <For each={NAV}>
            {(item) => (
              <Link to={item.to} current={page() === (item.to.split('/')[1] ?? '')}>
                <item.icon />
                <span>{t(item.key)}</span>
              </Link>
            )}
          </For>
        </div>
        <div class="side-lists">
          <button class="side-new" onClick={askNewPlaylist}>
            <Plus /> {t('newPlaylist')}
          </button>
          <For each={library.playlists}>
            {(playlist) => (
              <Link to={links.playlist(playlist.id)} current={page() === 'playlist' && segments()[1] === playlist.id}>
                {playlist.name}
              </Link>
            )}
          </For>
        </div>
      </nav>

      <main>
        <div class="top">
          <SearchBox />
          <button class="button quiet" classList={{ live: status() === 'on' }} aria-expanded={jamOpen()} onClick={() => setJamOpen(!jamOpen())}>
            <Users /> {t('jam')}
          </button>
        </div>
        <Show when={path()} keyed>
          <div class="page">
            <Switch fallback={<NotFound />}>
              <Match when={page() === ''}>
                <Home />
              </Match>
              <Match when={page() === 'search'}>
                <Search spotify={config()?.spotifySearch ?? false} />
              </Match>
              <Match when={page() === 'library'}>
                <LibraryView tab={segments()[1] ?? ''} />
              </Match>
              <Match when={page() === 'collection'}>
                <CollectionView id={segments()[1] ?? ''} />
              </Match>
              <Match when={page() === 'artist'}>
                <ArtistView id={segments()[1] ?? ''} />
              </Match>
              <Match when={page() === 'playlist'}>
                <PlaylistView id={segments()[1] ?? ''} />
              </Match>
              <Match when={page() === 'plugins'}>
                <PluginsView desktop={config()?.desktop ?? false} />
              </Match>
              <Match when={page() === 'settings'}>
                <SettingsView config={config()} />
              </Match>
            </Switch>
          </div>
        </Show>
      </main>

      <Show when={jamOpen()}>
        <JamPanel />
      </Show>
      <Dock />
      <Show when={nowOpen()}>
        <NowPlaying />
      </Show>
      {/* Always mounted: moving or removing the frame would restart the video. */}
      <div class="video" classList={{ shown: onVideo() && (nowOpen() || settings.showVideo), full: nowOpen() }}>
        <div id="video" />
        <button class="icon" aria-label={t('hideVideo')} onClick={() => setSettings('showVideo', false)}>
          <X />
        </button>
      </div>
      <Overlays />
    </div>
  )
}
