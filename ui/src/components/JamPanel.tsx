import { For, Show, createEffect, createSignal, onMount } from 'solid-js'
import { X } from 'lucide-solid'
import { t } from '../lib/i18n'
import { createJam, inviteLink, isHost, jam, joinJam, leaveJam, say, setJamOpen as setGuests, status } from '../state/jam'
import { setJamOpen } from '../state/overlay'
import { setSettings, settings } from '../state/settings'
import { toast } from '../state/toast'
import { Switcher } from './parts'

export function JamPanel(props: { desktop: boolean }) {
  const [code, setCode] = createSignal('')
  const [text, setText] = createSignal('')
  let panel!: HTMLElement
  let chat: HTMLDivElement | undefined
  onMount(() => panel.focus())
  createEffect(() => {
    void jam.chat.length
    chat?.scrollTo({ top: chat.scrollHeight })
  })
  return (
    <aside class="jam" ref={panel} tabindex="-1" aria-label={t('jam')}>
      <header>
        <h2>{status() === 'on' ? jam.code : t('jam')}</h2>
        <button class="icon" aria-label={t('close')} onClick={() => setJamOpen(false)}>
          <X />
        </button>
      </header>
      <Show when={status() !== 'connecting'} fallback={<p class="dim">{t('connecting')}</p>}>
        <Show
          when={status() === 'on'}
          fallback={
            <>
              <p class="dim">{t('jamHint')}</p>
              <label class="field">
                <span>{t('yourName')}</span>
                <input value={settings.jamName} maxlength={24} onInput={(event) => setSettings('jamName', event.currentTarget.value)} />
              </label>
              <button class="button" onClick={createJam}>
                {t('startJam')}
              </button>
              <form class="inline" onSubmit={(event) => (event.preventDefault(), code().length === 6 && joinJam(code()))}>
                <input
                  aria-label={t('jamCode')}
                  placeholder={t('jamCode')}
                  maxlength={6}
                  value={code()}
                  onInput={(event) => setCode(event.currentTarget.value.toUpperCase())}
                />
                <button class="button quiet">{t('joinJam')}</button>
              </form>
            </>
          }
        >
          <ul class="members">
            <For each={jam.members}>
              {(member) => (
                <li>
                  {member.name}
                  <span class="dim">{[member.id === jam.host && t('host'), member.id === jam.me && t('you')].filter(Boolean).join(', ')}</span>
                </li>
              )}
            </For>
          </ul>
          <Show when={isHost()}>
            <div class="setting">
              <strong>{t('guestsControl')}</strong>
              <Switcher on={jam.open} label={t('guestsControl')} onChange={setGuests} />
            </div>
          </Show>
          <Show when={!props.desktop || settings.jamServer} fallback={<p class="dim">{t('jamServerMissing')}</p>}>
            <button class="button" onClick={() => navigator.clipboard.writeText(inviteLink()).then(() => toast(t('copied')))}>
              {t('invite')}
            </button>
          </Show>
          <div class="chat" ref={chat} role="log">
            <For each={jam.chat}>
              {(message) => (
                <p>
                  <strong>{message.from.name}</strong> {message.text}
                </p>
              )}
            </For>
          </div>
          <form class="inline" onSubmit={(event) => (event.preventDefault(), say(text()), setText(''))}>
            <input aria-label={t('message')} placeholder={t('message')} maxlength={500} value={text()} onInput={(event) => setText(event.currentTarget.value)} />
            <button class="button quiet">{t('send')}</button>
          </form>
          <button class="link" onClick={leaveJam}>
            {t('leave')}
          </button>
        </Show>
      </Show>
    </aside>
  )
}
