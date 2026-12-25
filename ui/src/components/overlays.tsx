import { For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { X } from 'lucide-solid'
import { sourceName, t } from '../lib/i18n'
import { enqueue, playNext, playTracks } from '../player/player'
import { api } from '../lib/api'
import { addToPlaylist, createPlaylist, library } from '../state/library'
import { type Dialog, type Menu, type MenuAction, dialog, menu, setDialog, setMenu, setNowOpen } from '../state/overlay'
import { go, links } from '../state/router'
import { dismiss, toast, toasts } from '../state/toast'

function MenuBody(props: { menu: Menu }) {
  let box!: HTMLDivElement
  const [picking, setPicking] = createSignal(false)
  const track = () => props.menu.track
  const actions = (): MenuAction[] => [
    { label: t('playNext'), run: () => playNext(track()) },
    { label: t('addQueue'), run: () => (enqueue(track()), toast(t('queued'))) },
    {
      label: t('radio'),
      run: () => {
        const seed = track()
        api.related({ ...seed }).then((similar) => playTracks([seed, ...similar]), () => toast(t('serviceDown')))
      }
    },
    ...(track().artistId ? [{ label: t('goArtist'), run: () => (setNowOpen(false), go(links.artist(track().artistId!))) }] : []),
    ...(track().url
      ? [
          { label: t('copyLink'), run: () => void navigator.clipboard.writeText(track().url).then(() => toast(t('copied'))) },
          { label: t('openSource', { source: sourceName[track().source] }), run: () => void window.open(track().url, '_blank', 'noopener') }
        ]
      : []),
    ...props.menu.extra
  ]
  const playlists = (): MenuAction[] => [
    {
      label: t('newPlaylist'),
      run: () => {
        const song = track()
        setDialog({
          title: t('newPlaylist'),
          field: { label: t('playlistName'), value: '' },
          confirm: t('create'),
          run: (name) => (createPlaylist(name, [song]), toast(t('added', { name })))
        })
      }
    },
    ...library.playlists.map((playlist) => ({
      label: playlist.name,
      run: () => (addToPlaylist(playlist.id, track()), toast(t('added', { name: playlist.name })))
    }))
  ]
  const place = () => {
    const { x, y } = props.menu
    box.style.left = `${Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8))}px`
    box.style.top = `${Math.max(8, y + box.offsetHeight > innerHeight - 8 ? y - box.offsetHeight : y)}px`
  }
  onMount(() => {
    const before = document.activeElement as HTMLElement | null
    const outside = (event: Event) => void (box.contains(event.target as Node) || setMenu(null))
    addEventListener('pointerdown', outside, true)
    addEventListener('wheel', outside, { passive: true })
    addEventListener('resize', outside)
    onCleanup(() => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('wheel', outside)
      removeEventListener('resize', outside)
      if (!document.querySelector('dialog[open]')) before?.focus({ preventScroll: true })
    })
  })
  createEffect(() => {
    picking()
    place()
    box.querySelector('button')?.focus({ preventScroll: true })
  })
  const step = (event: KeyboardEvent) => {
    const items = [...box.querySelectorAll('button')]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
    if (move === undefined) return
    event.preventDefault()
    event.stopPropagation()
    items.at(move % items.length)?.focus()
  }
  const Item = (item: { action: MenuAction }) => (
    <button role="menuitem" onClick={() => (setMenu(null), item.action.run())}>
      {item.action.label}
    </button>
  )
  return (
    <div class="menu" role="menu" ref={box} onKeyDown={step}>
      <Show
        when={picking()}
        fallback={
          <>
            <button role="menuitem" onClick={() => setPicking(true)}>
              {t('addPlaylist')}
            </button>
            <For each={actions()}>{(action) => <Item action={action} />}</For>
          </>
        }
      >
        <For each={playlists()}>{(action) => <Item action={action} />}</For>
      </Show>
    </div>
  )
}

function DialogBody(props: { dialog: Dialog }) {
  let box!: HTMLDialogElement
  const [value, setValue] = createSignal(props.dialog.field?.value ?? '')
  onMount(() => box.showModal())
  return (
    <dialog ref={box} onClose={() => setDialog(null)} onClick={(event) => event.target === box && box.close()}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const run = props.dialog.run
          box.close()
          run(value().trim())
        }}
      >
        <h2>{props.dialog.title}</h2>
        <Show when={props.dialog.text}>
          <p>{props.dialog.text}</p>
        </Show>
        <Show when={props.dialog.field}>
          {(field) => (
            <label class="field">
              <span>{field().label}</span>
              <input required value={value()} maxlength={500} onInput={(event) => setValue(event.currentTarget.value)} autofocus />
            </label>
          )}
        </Show>
        <div class="actions">
          <button type="button" class="button quiet" onClick={() => box.close()}>
            {t('cancel')}
          </button>
          <button class="button" classList={{ danger: props.dialog.danger }}>
            {props.dialog.confirm}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export const Overlays = () => (
  <>
    <Show when={menu()} keyed>
      {(value) => <MenuBody menu={value} />}
    </Show>
    <Show when={dialog()} keyed>
      {(value) => <DialogBody dialog={value} />}
    </Show>
    <div class="toasts" role="status">
      <For each={toasts()}>
        {(item) => (
          <div class="toast">
            <span>{item.text}</span>
            <Show when={item.action}>
              {(action) => (
                <button class="link" onClick={() => (dismiss(item.id), action().run())}>
                  {action().label}
                </button>
              )}
            </Show>
            <button class="icon" aria-label={t('dismiss')} onClick={() => dismiss(item.id)}>
              <X />
            </button>
          </div>
        )}
      </For>
    </div>
  </>
)
