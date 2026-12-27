import { move } from './lib/moving'

// Settings are read as soon as their module loads, so anything that moves them comes first.
if (await move()) await import('./start')
