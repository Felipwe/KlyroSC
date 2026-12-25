import { For, type JSX, Match, type Resource, Show, Switch } from 'solid-js'
import { t } from '../lib/i18n'
import type { Artist, Collection } from '../lib/types'
import { go, links } from '../state/router'
import { Cover } from './Cover'

export function Link(props: { to: string; class?: string; current?: boolean; children: JSX.Element }) {
  return (
    <a
      href={props.to}
      class={props.class}
      aria-current={props.current ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        go(props.to)
      }}
    >
      {props.children}
    </a>
  )
}

export const CollectionCard = (props: { item: Collection }) => (
  <Link to={links.collection(props.item.id)} class="card">
    <Cover src={props.item.artwork} size="large" />
    <span class="card-title">{props.item.title}</span>
    <span class="card-sub">{props.item.subtitle}</span>
  </Link>
)

export const ArtistCard = (props: { item: Artist }) => (
  <Link to={links.artist(props.item.id)} class="card person">
    <Cover src={props.item.artwork} size="large" round />
    <span class="card-title">{props.item.name}</span>
  </Link>
)

export const Shelf = (props: { title: string; children: JSX.Element }) => (
  <section>
    <h2>{props.title}</h2>
    <div class="shelf">{props.children}</div>
  </section>
)

export const Empty = (props: { title: string; hint?: string; children?: JSX.Element }) => (
  <div class="empty">
    <h2>{props.title}</h2>
    <Show when={props.hint}>
      <p>{props.hint}</p>
    </Show>
    {props.children}
  </div>
)

export const RowSkeleton = (props: { rows?: number }) => (
  <ul class="tracks" aria-hidden="true">
    <For each={Array(props.rows ?? 8)}>
      {() => (
        <li class="row ghost">
          <span class="row-main">
            <span class="cover" />
            <span class="row-text">
              <i />
              <i />
            </span>
          </span>
        </li>
      )}
    </For>
  </ul>
)

/** Loading, failure with a way out, or the content. */
export function Loaded<T>(props: { from: Resource<T>; retry: () => void; skeleton?: JSX.Element; children: (value: T) => JSX.Element }) {
  const failure = () => (props.from.error as { code?: string } | undefined)?.code
  return (
    <Switch>
      <Match when={props.from.error}>
        <Empty title={t(failure() === 'not_found' || failure() === 'invalid' ? 'notFound' : failure() === 'offline' ? 'offline' : 'serviceDown')}>
          <button class="button" onClick={props.retry}>
            {t('retry')}
          </button>
        </Empty>
      </Match>
      <Match when={props.from.loading}>{props.skeleton ?? <RowSkeleton />}</Match>
      <Match when={props.from()}>{(value) => props.children(value())}</Match>
    </Switch>
  )
}

export const Switcher = (props: { on: boolean; label: string; onChange: (on: boolean) => void }) => (
  <button class="switch" role="switch" aria-checked={props.on} aria-label={props.label} onClick={() => props.onChange(!props.on)}>
    <i />
  </button>
)

export const Setting = (props: { title: string; hint?: string; children: JSX.Element }) => (
  <div class="setting">
    <div>
      <strong>{props.title}</strong>
      <Show when={props.hint}>
        <p>{props.hint}</p>
      </Show>
    </div>
    <div class="setting-control">{props.children}</div>
  </div>
)
