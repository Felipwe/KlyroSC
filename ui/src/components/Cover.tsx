import { Show, createSignal, createEffect, on } from 'solid-js'
import { sized } from '../lib/util'

export function Cover(props: { src: string | null; size?: 'small' | 'large'; round?: boolean; class?: string }) {
  const [state, setState] = createSignal<'loading' | 'ready' | 'broken'>('loading')
  createEffect(on(() => props.src, () => setState('loading'), { defer: true }))
  return (
    <div class={`cover ${props.class ?? ''}`} classList={{ round: props.round }}>
      <Show when={props.src && state() !== 'broken'} fallback={<Mark />}>
        <img
          src={sized(props.src, props.size ?? 'small')!}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          classList={{ ready: state() === 'ready' }}
          onLoad={() => setState('ready')}
          onError={() => setState('broken')}
        />
      </Show>
    </div>
  )
}

export const Mark = () => (
  <svg class="mark" viewBox="0 0 64 64" aria-hidden="true">
    <path class="mark-long" d="M18 18 46 46" />
    <path d="M46 18 38.5 25.5M25.5 38.5 18 46" />
  </svg>
)
