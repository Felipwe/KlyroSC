import { For, Show } from 'solid-js'
import { Setting, Switcher } from '../components/parts'
import type { ServerConfig } from '../lib/api'
import { countryName, t } from '../lib/i18n'
import { download, pickFile } from '../lib/util'
import { PRESETS } from '../player/eq'
import { importLibrary, library } from '../state/library'
import { BANDS, THEMES, type Theme, readTheme, setSettings, settings } from '../state/settings'
import { theme } from '../state/theme'
import { toast } from '../state/toast'
import { checkUpdate, checking } from '../state/update'

const COUNTRIES = ['AR', 'AU', 'BR', 'CA', 'CL', 'CO', 'DE', 'ES', 'FR', 'GB', 'IT', 'JP', 'KR', 'MX', 'NL', 'PE', 'PT', 'US']

async function readJson(): Promise<unknown> {
  const file = await pickFile('.json,application/json')
  if (!file) return undefined
  try {
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}

function addTheme(created: Theme) {
  setSettings('customThemes', (all) => [...all.filter((other) => other.id !== created.id), created])
  setSettings('theme', created.id)
}

async function importTheme() {
  const raw = await readJson()
  if (raw === undefined) return
  const read = readTheme(raw)
  if (read) addTheme(read)
  else toast(t('invalidFile'))
}

async function importBackup() {
  const raw = await readJson()
  if (raw === undefined) return
  if (raw && typeof raw === 'object' && ('liked' in raw || 'favorites' in raw || 'playlists' in raw)) {
    toast(t('imported', { n: importLibrary(raw) }))
  } else toast(t('invalidFile'))
}

const Swatch = (props: { theme: Theme; active: boolean; onPick: () => void }) => (
  <button
    class="swatch"
    aria-pressed={props.active}
    onClick={props.onPick}
    style={{ '--s-bg': props.theme.bg, '--s-surface': props.theme.surface, '--s-text': props.theme.text, '--s-accent': props.theme.accent }}
  >
    <span class="swatch-art" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
    {props.theme.name}
  </button>
)

const PARTS = [
  ['bg', 'colorBg'],
  ['surface', 'colorSurface'],
  ['text', 'colorText'],
  ['accent', 'colorAccent']
] as const

function ThemeEditor(props: { theme: Theme }) {
  const edit = (patch: Partial<Theme>) => setSettings('customThemes', (one) => one.id === props.theme.id, patch)
  return (
    <div class="editor">
      <label class="field">
        <span>{t('themeName')}</span>
        <input value={props.theme.name} maxlength={40} onChange={(event) => edit({ name: event.currentTarget.value || t('themeName') })} />
      </label>
      <For each={PARTS}>
        {([part, label]) => (
          <label class="color">
            <input type="color" value={props.theme[part]} onInput={(event) => edit({ [part]: event.currentTarget.value })} />
            {t(label)}
          </label>
        )}
      </For>
      <div class="actions">
        <button class="button quiet" onClick={() => download(`${props.theme.name}.xmrsc-theme.json`, { ...props.theme })}>
          {t('exportTheme')}
        </button>
        <button
          class="button quiet"
          onClick={() => {
            const id = props.theme.id
            setSettings('theme', 'auto')
            setSettings('customThemes', (all) => all.filter((other) => other.id !== id))
          }}
        >
          {t('delete')}
        </button>
      </div>
    </div>
  )
}

export function SettingsView(props: { config: ServerConfig | undefined }) {
  const custom = () => settings.customThemes.find((one) => one.id === settings.theme)
  const preset = () => Object.keys(PRESETS).find((name) => PRESETS[name]!.every((gain, i) => gain === settings.eq[i])) ?? ''
  const auto = (): Theme => ({ ...THEMES[0]!, id: 'auto', name: t('auto'), surface: THEMES[1]!.bg })
  return (
    <div class="settings">
      <section>
        <h2>{t('appearance')}</h2>
        <div class="swatches">
          <For each={[auto(), ...THEMES, ...settings.customThemes]}>
            {(one) => <Swatch theme={one} active={settings.theme === one.id} onPick={() => setSettings('theme', one.id)} />}
          </For>
        </div>
        <div class="actions">
          <button class="button quiet" onClick={() => addTheme({ ...theme(), id: `custom-${crypto.randomUUID()}`, name: t('themeName') })}>
            {t('newTheme')}
          </button>
          <button class="button quiet" onClick={importTheme}>
            {t('importTheme')}
          </button>
        </div>
        <Show when={custom()}>{(one) => <ThemeEditor theme={one()} />}</Show>
        <Setting title={t('coverAccent')} hint={t('coverAccentHint')}>
          <Switcher on={settings.coverAccent} label={t('coverAccent')} onChange={(on) => setSettings('coverAccent', on)} />
        </Setting>
      </section>

      <section>
        <h2>{t('sound')}</h2>
        <Setting title={t('equalizer')} hint={t('equalizerHint')}>
          <Switcher on={settings.eqOn} label={t('equalizer')} onChange={(on) => setSettings('eqOn', on)} />
        </Setting>
        <Show when={settings.eqOn}>
          <div class="tabs">
            <For each={Object.entries(PRESETS)}>
              {([name, gains]) => (
                <button aria-pressed={preset() === name} onClick={() => setSettings('eq', [...gains])}>
                  {t(name as 'flat')}
                </button>
              )}
            </For>
          </div>
          <div class="eq">
            <For each={BANDS}>
              {(band, i) => (
                <label>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={settings.eq[i()]}
                    aria-valuetext={`${settings.eq[i()]} dB`}
                    onInput={(event) => setSettings('eq', i(), event.currentTarget.valueAsNumber)}
                  />
                  {band >= 1000 ? `${band / 1000}k` : band}
                </label>
              )}
            </For>
          </div>
        </Show>
        <Setting title={t('showVideo')} hint={t('showVideoHint')}>
          <Switcher on={settings.showVideo} label={t('showVideo')} onChange={(on) => setSettings('showVideo', on)} />
        </Setting>
      </section>

      <section>
        <h2>{t('general')}</h2>
        <Setting title={t('language')}>
          <select value={settings.language} aria-label={t('language')} onChange={(event) => setSettings('language', event.currentTarget.value as 'pt' | 'en')}>
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </Setting>
        <Setting title={t('country')}>
          <select value={settings.country} aria-label={t('country')} onChange={(event) => setSettings('country', event.currentTarget.value)}>
            <For each={[...new Set([...COUNTRIES, settings.country])]}>
              {(code) => (
                <option value={code} selected={code === settings.country}>
                  {countryName(code)}
                </option>
              )}
            </For>
          </select>
        </Setting>
        <Show when={props.config?.desktop}>
          <Setting title={t('autoUpdate')} hint={t('autoUpdateHint')}>
            <Switcher on={settings.autoUpdate} label={t('autoUpdate')} onChange={(on) => setSettings('autoUpdate', on)} />
          </Setting>
          <Setting title={t('jamServer')} hint={t('jamServerHint')}>
            <input
              type="url"
              value={settings.jamServer}
              placeholder={props.config?.jamServer ?? 'https://'}
              aria-label={t('jamServer')}
              onChange={(event) => setSettings('jamServer', /^https:\/\/[^/]+/.exec(event.currentTarget.value.trim())?.[0] ?? '')}
            />
          </Setting>
        </Show>
      </section>

      <section>
        <h2>{t('data')}</h2>
        <p class="dim">
          {t('dataHint')} {t('importHint')}
        </p>
        <div class="actions">
          <button class="button quiet" onClick={() => download('xmrsc-backup.json', library)}>
            {t('export')}
          </button>
          <button class="button quiet" onClick={importBackup}>
            {t('import')}
          </button>
        </div>
      </section>
      <div class="setting">
        <p>XmrSC {props.config?.version}</p>
        <Show when={props.config?.desktop}>
          <button class="button quiet" disabled={checking()} onClick={() => checkUpdate(true)}>
            {t(checking() ? 'checkingUpdate' : 'checkUpdate')}
          </button>
        </Show>
      </div>
    </div>
  )
}
