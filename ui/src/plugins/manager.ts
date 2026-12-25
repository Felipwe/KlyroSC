import { createEffect, createMemo, createRoot, mapArray, onCleanup } from 'solid-js'
import { unwrap } from 'solid-js/store'
import { load, save } from '../lib/storage'
import { setSettings, settings } from '../state/settings'
import { BUILT_IN, type BuiltIn, type Context } from './builtin'
import { runSandboxed } from './sandbox'
import { type Manifest, readManifest } from './sandbox-manifest'

export const isOn = (plugin: BuiltIn) => settings.plugins[plugin.id]?.on ?? plugin.on

export function setOn(id: string, on: boolean) {
  setSettings('plugins', id, (old) => ({ config: old?.config ?? {}, on }))
}

export const contextOf = (plugin: BuiltIn): Context => ({
  config: () => ({ ...plugin.config, ...settings.plugins[plugin.id]?.config }),
  save: (patch) =>
    setSettings('plugins', plugin.id, (old) => ({ on: old?.on ?? plugin.on, config: { ...old?.config, ...patch } }))
})

export interface External {
  manifest: Manifest
  code: string
}

export const externals = createRoot(() =>
  createMemo(() =>
    settings.external.flatMap(({ code }): External[] => {
      const manifest = readManifest(code)
      return manifest ? [{ manifest, code }] : []
    })
  )
)

const slot = (id: string) => `external:${id}`
export const isExternalOn = (id: string) => settings.plugins[slot(id)]?.on ?? false
export const setExternalOn = (id: string, on: boolean) => setOn(slot(id), on)

export function install({ manifest, code }: External) {
  const others = unwrap(settings).external.filter((other) => readManifest(other.code)?.id !== manifest.id)
  setExternalOn(manifest.id, false)
  setSettings('external', [...others, { code }])
  setExternalOn(manifest.id, true)
}

export function uninstall(id: string) {
  setExternalOn(id, false)
  setSettings('external', (all) => all.filter((plugin) => readManifest(plugin.code)?.id !== id))
  save(`plugin:${id}`, null)
}

export function startPlugins(desktop: boolean) {
  createRoot(() => {
    for (const plugin of BUILT_IN) {
      if (!plugin.start || (plugin.desktop && !desktop)) continue
      const context = contextOf(plugin)
      const enabled = createMemo(() => isOn(plugin))
      createEffect(() => enabled() && onCleanup(plugin.start!(context)))
    }
    const run = mapArray(externals, ({ manifest, code }) => {
      const enabled = createMemo(() => isExternalOn(manifest.id))
      const store = { get: () => load(`plugin:${manifest.id}`), set: (value: unknown) => save(`plugin:${manifest.id}`, value) }
      createEffect(() => enabled() && onCleanup(runSandboxed(code, manifest, store, () => setExternalOn(manifest.id, false))))
    })
    createEffect(run)
  })
}
