import { loadLarge, saveLarge } from './storage'

/** The ports the desktop app uses. */
const PORTS = /^476(19|2[0-8])$/
const FLAG = 'xmr:moved'

const post = (path: string, body: unknown) =>
  fetch(`/api/desktop/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/**
 * The desktop app moved from `127.0.0.1`, where YouTube refuses to play, to `localhost`.
 * Browsers keep data per address, so the first start carries it over. False means the page
 * is on its way to the other address.
 */
export async function move(): Promise<boolean> {
  if (!PORTS.test(location.port)) return true
  try {
    if (location.hostname === '127.0.0.1') {
      const small = Object.fromEntries(Object.entries({ ...localStorage }).filter(([key]) => key.startsWith('xmr:')))
      const library = await loadLarge('library').catch(() => null)
      if (!(await post('moving', { small, library: library ?? null })).ok) return true
      location.replace(`http://localhost:${location.port}/?moved`)
      return false
    }
    if (location.search !== '?moved') return true
    if (!localStorage.getItem(FLAG)) {
      const data = (await (await fetch('/api/desktop/moving')).json()) as { small: Record<string, string>; library: unknown } | null
      if (data?.library) await saveLarge('library', data.library)
      for (const [key, value] of Object.entries(data?.small ?? {})) localStorage.setItem(key, value)
      localStorage.setItem(FLAG, '1')
    }
    await post('moved', {})
    history.replaceState(null, '', '/')
  } catch (error) {
    console.error('could not bring the data over', error)
  }
  return true
}
