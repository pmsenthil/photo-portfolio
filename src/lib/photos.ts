import catalog from './catalog.json'
import { site } from '../site.config'

export const albums = catalog.albums
export type Album = (typeof albums)[number]
export const quantity = (n: number) => (n === 1 ? '1 photograph' : n + ' photographs')

// Both builds use the same components. A request can supply a private draft or a published snapshot.
export function exhibition(locals: App.Locals) {
  const { profile, albums } = locals.library ?? { profile: site, albums: catalog.albums }
  const photos = albums.flatMap((a) => a.photos.map((p) => ({ ...p, album: a.title, link: a.url })))
  const featured = photos.filter((p) => albums.some((a) => a.photos[0]?.id === p.id))
  return { profile, albums, photos, featured }
}
