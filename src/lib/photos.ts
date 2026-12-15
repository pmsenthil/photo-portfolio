import catalog from './catalog.json'
import { site } from '../site.config'
import { coverOf } from './rotation.mjs'

export const albums = catalog.albums
export type Album = (typeof albums)[number]
export const quantity = (n: number) => (n === 1 ? '1 photograph' : n + ' photographs')

// Both builds use the same components. A request can supply a private draft or a published snapshot.
export function exhibition(locals: App.Locals) {
  const source = locals.library ?? { profile: site, albums: catalog.albums }
  const { profile } = source
  // Each album's cover today (it rotates daily through the album's photos).
  const albums = source.albums.map((a) => ({ ...a, cover: coverOf(a as { photos: typeof a.photos; coverDay?: string }) }))
  const photos = albums.flatMap((a) => a.photos.map((p) => ({ ...p, album: a.title, link: a.url })))
  const covers = new Set(albums.map((a) => a.cover?.id))
  const featured = photos.filter((p) => covers.has(p.id))
  return { profile, albums, photos, featured }
}
