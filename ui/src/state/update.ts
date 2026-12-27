import { createSignal } from 'solid-js'
import { type UpdateStatus, api } from '../lib/api'
import { t } from '../lib/i18n'
import { player } from '../player/player'
import { settings } from './settings'
import { toast } from './toast'

const HOUR = 3_600_000
export const [checking, setChecking] = createSignal(false)
/** What was already announced, so the same version is not mentioned again. */
let told = ''

/** Desktop: downloads the new version in place. It runs from the next start. */
export async function checkUpdate(asked = false) {
  if (checking()) return
  setChecking(true)
  const status = await api.update().catch((): UpdateStatus => ({ state: 'failed' }))
  setChecking(false)
  if (status.state === 'ready' || status.state === 'manual') {
    if (told === status.version && !asked) return
    told = status.version
    const action =
      status.state === 'ready'
        ? { label: t('restart'), run: () => void api.restart() }
        : { label: t('download'), run: () => void window.open(status.url, '_blank', 'noopener') }
    toast(t(status.state === 'ready' ? 'updateReady' : 'updateManual', { v: status.version }), action, true)
  } else if (asked) toast(t(status.state === 'current' ? 'upToDate' : 'updateFailed'))
}

/** Web: a page left open since before a deploy reloads itself, but never in the middle of a song. */
async function checkPage(build: string) {
  const fresh = await api.config().catch(() => null)
  if (!fresh?.build || fresh.build === build) return
  const idle = !player.playing && !player.loading && document.hidden
  if (idle) return location.reload()
  if (told === fresh.build) return
  told = fresh.build
  toast(t('pageUpdated'), { label: t('reload'), run: () => location.reload() }, true)
}

export async function startUpdates() {
  const config = await api.config().catch(() => null)
  if (!config) return
  if (config.desktop) {
    const automatic = () => void (settings.autoUpdate && checkUpdate())
    setTimeout(automatic, 8_000)
    setInterval(automatic, 6 * HOUR)
  } else if (config.build) {
    setInterval(() => void checkPage(config.build), HOUR / 4)
    document.addEventListener('visibilitychange', () => void checkPage(config.build))
  }
}
