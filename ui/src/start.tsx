import '@fontsource-variable/onest/index.css'
import './styles.css'
import { render } from 'solid-js/web'
import { createEffect } from 'solid-js'
import { App } from './App'
import { startPlayer } from './player/player'
import { startJam } from './state/jam'
import { startLibrary } from './state/library'
import { settings } from './state/settings'
import { startUpdates } from './state/update'
import { startTheme } from './state/theme'

startTheme()
await startLibrary()
render(() => {
  createEffect(() => (document.documentElement.lang = settings.language === 'pt' ? 'pt-BR' : 'en'))
  return <App />
}, document.getElementById('root')!)
startJam()
startPlayer()
startUpdates()
