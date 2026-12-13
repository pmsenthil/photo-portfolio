import catalog from './catalog.json'
export { site as profile } from '../site.config'

export const albums = catalog.albums
export type Album = (typeof albums)[number]
export const photos = albums.flatMap((a) => a.photos.map((p) => ({ ...p, album: a.title, link: a.url })))
export const featured = photos.filter((p) => albums.some((a) => a.photos[0]?.id === p.id))
export const quantity = (n: number) => (n === 1 ? '1 photograph' : n + ' photographs')
