import { describe, expect, it } from 'vitest'
import { contrast, readable, vivid } from '../src/lib/color'
import { md5 } from '../src/lib/md5'
import type { Track } from '../src/lib/types'
import { clock, moved, readTrack } from '../src/lib/util'
import * as q from '../src/player/queue'
import { readManifest } from '../src/plugins/sandbox-manifest'
import { merged, readLibrary } from '../src/state/library-data'

const track = (id: string): Track => ({
  id: `sc:${id}`, source: 'soundcloud', title: id, artist: 'x', artistId: null, artwork: null, duration: 100, url: '', access: 'full'
})
const queue = (ids: string, index = 0): q.Queue => ({ ...q.emptyQueue(), tracks: [...ids].map(track), index })
const ids = (value: q.Queue) => value.tracks.map((item) => item.title).join('')

describe('queue', () => {
  it('ends, loops or repeats one', () => {
    expect(q.nextIndex(queue('abc', 2), true)).toBeNull()
    expect(q.nextIndex({ ...queue('abc', 2), repeat: 'all' }, true)).toBe(0)
    expect(q.nextIndex({ ...queue('abc', 1), repeat: 'one' }, true)).toBe(1)
    expect(q.nextIndex({ ...queue('abc', 1), repeat: 'one' }, false)).toBe(2)
  })

  it('shuffles only what is next and restores the order', () => {
    const on = q.setShuffle(queue('abcdef', 1), true, () => 0)
    expect(ids(on).slice(0, 2)).toBe('ab')
    expect(ids(on)).not.toBe('abcdef')
    const off = q.setShuffle(q.append({ ...on, index: 3 }, [track('z')]), false)
    expect(ids(off)).toBe('abcdefz')
    expect(q.currentOf(off)).toEqual(on.tracks[3])
  })

  it('keeps the playing song in place when others move or leave', () => {
    expect(q.currentOf(q.removeAt(queue('abc', 1), 0))!.title).toBe('b')
    expect(ids(q.removeAt(queue('abc', 1), 1))).toBe('abc')
    expect(ids(q.moveAt(queue('abcd', 0), 3, 1))).toBe('adbc')
    expect(ids(q.moveAt(queue('abcd', 1), 2, 1))).toBe('abcd')
    expect(ids(q.insertNext(queue('abc', 0), track('z')))).toBe('azbc')
  })
})

describe('library', () => {
  const legacy = {
    favorites: [{ track: { id: 42, title: 'Old', artist: 'Band', artistId: 7, artwork: 'https://i/x.jpg', duration: 90, url: 'https://soundcloud.com/a/b', snippet: true }, addedAt: 1 }],
    playlists: [{ id: 'p', name: 'Mix', tracks: [{ id: 43, title: 'Two', artist: 'Band' }, { nope: true }] }],
    history: [{ track: { id: 42, title: 'Old', artist: 'Band' }, playedAt: 99 }]
  }

  it('reads a KlyroSC library', () => {
    const read = readLibrary(legacy)
    expect(read.liked[0]).toMatchObject({ id: 'sc:42', artistId: 'sc:7', access: 'preview', source: 'soundcloud' })
    expect(read.playlists[0]!.tracks).toHaveLength(1)
    expect(read.history[0]!.at).toBe(99)
  })

  it('adds a backup without duplicating or losing anything', () => {
    const mine = { liked: [track('1')], playlists: [{ id: 'p', name: 'Mine', tracks: [track('9')] }], history: [] }
    const once = merged(mine, readLibrary(legacy))
    expect(merged(once, readLibrary(legacy)).liked).toEqual(once.liked)
    expect(once.liked.map((item) => item.id)).toEqual(['sc:1', 'sc:42'])
    expect(once.playlists[0]).toMatchObject({ name: 'Mine' })
    expect(once.playlists[0]!.tracks).toHaveLength(2)
  })

  it('survives garbage', () => {
    for (const raw of [null, 3, [], { liked: 'x', playlists: [1], history: {} }]) {
      expect(readLibrary(raw)).toEqual({ liked: [], playlists: [], history: [] })
    }
    expect(readTrack({ id: 'sc:../x', title: 'a' })).toBeNull()
    expect(readTrack({ id: 'yt:abc', title: 'a', url: 'javascript:alert(1)' })!.url).toBe('')
  })
})

describe('plugins', () => {
  const code = (json: string) => `/* @xmrsc ${json} */\nxmr.log('hi')`

  it('reads a manifest and refuses unknown permissions', () => {
    expect(readManifest(code('{"id":"hello","name":"Hello","permissions":["network"]}'))).toMatchObject({ id: 'hello', permissions: ['network'] })
    expect(readManifest(code('{"id":"hello","name":"Hello","permissions":["disk"]}'))).toBeNull()
    expect(readManifest(code('{"id":"../x","name":"Hello"}'))).toBeNull()
    expect(readManifest('alert(1)')).toBeNull()
  })
})

describe('helpers', () => {
  it('hashes like md5', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6')
    expect(md5('ação'.repeat(40))).toHaveLength(32)
  })

  it('makes accents readable on any background', () => {
    for (const background of [[21, 24, 27], [255, 255, 255]] as [number, number, number][]) {
      for (const color of [[240, 180, 41], [20, 20, 90], [128, 128, 128]] as [number, number, number][]) {
        expect(contrast(readable(color, background), background)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('finds a vivid colour, or none in greyscale', () => {
    const fill = (...rgba: number[]) => new Uint8ClampedArray(Array.from({ length: 400 }, () => rgba).flat())
    expect(vivid(fill(200, 30, 30, 255))).toEqual([200, 30, 30])
    expect(vivid(fill(90, 90, 92, 255))).toBeNull()
  })

  it('formats and moves', () => {
    expect([clock(0), clock(65), clock(3661), clock(NaN)]).toEqual(['0:00', '1:05', '1:01:01', '0:00'])
    expect(moved([1, 2, 3], 0, 2)).toEqual([2, 3, 1])
  })
})
