export type Source = 'soundcloud' | 'youtube' | 'spotify' | 'catalog'
export type Access = 'full' | 'preview' | 'blocked' | 'match'

export interface Track {
  id: string
  source: Source
  title: string
  artist: string
  artistId: string | null
  artwork: string | null
  /** seconds, 0 when unknown */
  duration: number
  url: string
  access: Access
}

export interface Collection {
  id: string
  source: Source
  title: string
  subtitle: string
  artwork: string | null
  trackCount: number
  url: string
  tracks?: Track[]
}

export interface Artist {
  id: string
  source: Source
  name: string
  artwork: string | null
  followers: number
  url: string
  tracks?: Track[]
  collections?: Collection[]
}

export interface Section {
  key: string
  title: string
  tracks: Track[]
  collections: Collection[]
}

export interface SearchResults {
  tracks: Track[]
  collections: Collection[]
  artists: Artist[]
  failed: Source[]
}

export type Opened =
  | { kind: 'track'; item: Track }
  | { kind: 'collection'; item: Collection }
  | { kind: 'artist'; item: Artist }

export type Stream = { type: 'hls' | 'progressive'; url: string } | { type: 'youtube'; id: string }

export interface Playback {
  stream: Stream
  via: Track
  matched: boolean
  preview: boolean
}

export interface Lyrics {
  synced: { time: number; text: string }[]
  plain: string | null
}
