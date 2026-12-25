import { createSignal } from 'solid-js'
import { clamp } from '../lib/util'

/** A thin track over a native range input, so keyboard and screen readers just work. */
export function Slider(props: {
  value: number
  max: number
  step: number
  label: string
  text?: string
  /** Only commits when released. */
  lazy?: boolean
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const [held, setHeld] = createSignal<number | null>(null)
  const shown = () => held() ?? props.value
  const commit = () => {
    const value = held()
    setHeld(null)
    if (value !== null) props.onChange(value)
  }
  return (
    <input
      type="range"
      class="slider"
      min={0}
      max={props.max || 1}
      step={props.step}
      disabled={props.disabled}
      value={shown()}
      aria-label={props.label}
      aria-valuetext={props.text}
      style={{ '--fill': `${clamp((shown() / (props.max || 1)) * 100, 0, 100)}%` }}
      onInput={(event) => {
        const value = event.currentTarget.valueAsNumber
        if (props.lazy) setHeld(value)
        else props.onChange(value)
      }}
      onChange={() => props.lazy && commit()}
      onKeyDown={(event) => event.stopPropagation()}
    />
  )
}
