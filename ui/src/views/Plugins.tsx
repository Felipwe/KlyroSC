import { For, Show, createSignal } from 'solid-js'
import { Setting, Switcher } from '../components/parts'
import { t, tr } from '../lib/i18n'
import { pickFile } from '../lib/util'
import { BUILT_IN, type BuiltIn } from '../plugins/builtin'
import { contextOf, externals, install, isExternalOn, isOn, setExternalOn, setOn, uninstall } from '../plugins/manager'
import { readManifest } from '../plugins/sandbox-manifest'
import { setDialog } from '../state/overlay'
import { toast } from '../state/toast'

function propose(code: string) {
  const manifest = readManifest(code)
  if (!manifest) return toast(t('invalidFile'))
  const list = manifest.permissions.map((permission) => t(`perm.${permission}`)).join(', ')
  setDialog({
    title: t('installAsk', { name: manifest.name }),
    text: list ? t('permissions', { list }) : t('noPermissions'),
    confirm: t('install'),
    run: () => (install({ manifest, code }), toast(t('installed', { name: manifest.name })))
  })
}

const fromFile = async () => {
  const file = await pickFile('.js,text/javascript')
  if (file) propose(await file.text())
}

const fromLink = () =>
  setDialog({
    title: t('installUrl'),
    field: { label: t('pluginUrl'), value: 'https://' },
    confirm: t('install'),
    run: async (url) => {
      try {
        if (!url.startsWith('https://')) throw new Error()
        const response = await fetch(url, { credentials: 'omit' })
        if (!response.ok) throw new Error()
        propose(await response.text())
      } catch {
        toast(t('invalidFile'))
      }
    }
  })

function Options(props: { plugin: BuiltIn }) {
  const context = contextOf(props.plugin)
  const [busy, setBusy] = createSignal(false)
  return (
    <div class="editor">
      <For each={props.plugin.fields}>
        {(field) => (
          <label class="field">
            <span>{tr(field.label)}</span>
            <input
              type={field.type === 'secret' ? 'password' : field.type}
              min={field.min}
              max={field.max}
              autocomplete="off"
              value={String(context.config()[field.key] ?? '')}
              onChange={(event) =>
                context.save({ [field.key]: field.type === 'number' ? event.currentTarget.valueAsNumber || field.min : event.currentTarget.value.trim() })
              }
            />
          </label>
        )}
      </For>
      <Show when={props.plugin.action}>
        {(action) => (
          <button class="button quiet" disabled={busy()} onClick={() => (setBusy(true), action().run(context).finally(() => setBusy(false)))}>
            {(context.config().user as string) || tr(action().label)}
          </button>
        )}
      </Show>
    </div>
  )
}

export function PluginsView(props: { desktop: boolean }) {
  return (
    <div class="settings">
      <section>
        <h2>{t('plugins')}</h2>
        <p class="dim">{t('pluginsHint')}</p>
        <For each={BUILT_IN.filter((plugin) => props.desktop || !plugin.desktop)}>
          {(plugin) => (
            <>
              <Setting title={tr(plugin.name)} hint={tr(plugin.about)}>
                <Switcher on={isOn(plugin)} label={tr(plugin.name)} onChange={(on) => setOn(plugin.id, on)} />
              </Setting>
              <Show when={isOn(plugin) && plugin.fields}>
                <Options plugin={plugin} />
              </Show>
            </>
          )}
        </For>
      </section>
      <section>
        <h2>{t('external')}</h2>
        <For each={externals()}>
          {({ manifest }) => (
            <Setting title={`${manifest.name} ${manifest.version}`} hint={manifest.description}>
              <button class="link" onClick={() => uninstall(manifest.id)}>
                {t('remove')}
              </button>
              <Switcher on={isExternalOn(manifest.id)} label={manifest.name} onChange={(on) => setExternalOn(manifest.id, on)} />
            </Setting>
          )}
        </For>
        <div class="actions">
          <button class="button quiet" onClick={fromFile}>
            {t('installFile')}
          </button>
          <button class="button quiet" onClick={fromLink}>
            {t('installUrl')}
          </button>
        </div>
      </section>
    </div>
  )
}
