import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChange, visibleLibrary, validatePublication } from '../online/library.mjs'

function draft() {
  const photos = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id, hidden: id === 'b' }))
  const albums = [
    { key: 'one', photos },
    { key: 'two', photos: [{ id: 'e' }] },
  ]
  const snapshot = { library: { albums } }
  return {
    snapshot,
    ids: () => albums[0].photos.map((p) => p.id),
    visible: () => visibleLibrary(snapshot.library).albums[0].photos.map((p) => p.id),
    edit: (action, id, fields = {}) => applyChange(snapshot, { action, id, key: 'one', ...fields }),
  }
}

test('Reordering keeps hidden photos private and the first visible photo becomes the cover', () => {
  const { edit, ids, visible } = draft()
  edit('move', 'a', { position: 3 })
  assert.deepEqual(ids(), ['b', 'c', 'd', 'a'])
  assert.deepEqual(visible(), ['c', 'd', 'a'])
  edit('picture', 'c', { title: 'Updated', cover: true })
  assert.deepEqual(ids(), ['b', 'c', 'd', 'a'])
  edit('move', 'd', { position: 0 })
  assert.deepEqual(visible(), ['d', 'c', 'a'])
})

test('Removed photos can be restored independently across albums and in any order', () => {
  const { snapshot, edit, ids, visible } = draft()
  edit('remove', 'c')
  edit('remove', 'e', { key: 'two' })
  edit('remove', 'a')
  edit('remove', 'b')
  assert.deepEqual(visible(), ['d'])
  assert.doesNotMatch(JSON.stringify(visibleLibrary(snapshot.library)), /"id":"[abce]"/)
  assert.throws(() => edit('reinstate', 'e'), { status: 400 })
  for (const id of ['b', 'c', 'a']) edit('reinstate', id)
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
  assert.deepEqual(visible(), ['a', 'c', 'd'])
  assert.equal(snapshot.removed.length, 1)
  edit('reinstate', 'e', { key: 'two' })
  assert.equal(snapshot.removed, undefined)
  assert.throws(() => edit('reinstate', 'a'), { status: 400 })
})

test('Invalid positions and foreign photo IDs cannot alter an album', () => {
  const { edit, ids } = draft()
  for (const position of [undefined, null, '1', 1.25, -1, 4]) {
    assert.throws(() => edit('move', 'a', { position }), { status: 400 })
  }
  assert.throws(() => edit('move', 'e', { position: 1 }), { status: 400 })
  assert.throws(() => edit('remove', 'e'), { status: 400 })
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
})

test('The final visible photograph in the portfolio cannot be removed by publication', () => {
  const { edit, snapshot } = draft()
  const published = structuredClone(snapshot.library)
  for (const id of ['a', 'c', 'd']) edit('remove', id)
  edit('remove', 'e', { key: 'two' })
  assert.throws(() => validatePublication(snapshot.library, published), /at least one photograph/)
})

test('Moving an album keeps URLs, contents and private settings attached to its key', () => {
  const { snapshot, edit } = draft()
  edit('create', null, { title: 'Travel' })
  edit('album', null, { key: 'travel', title: 'India', description: 'Monsoon', hidden: true })
  const original = structuredClone(snapshot.library.albums[0].photos)
  edit('moveAlbum', null, { key: 'travel', position: 0 })
  assert.deepEqual(
    snapshot.library.albums.map((a) => [a.key, a.order]),
    [
      ['travel', 1],
      ['one', 2],
      ['two', 3],
    ],
  )
  assert.equal(snapshot.library.albums[0].url, '/gallery/travel/')
  assert.deepEqual(snapshot.library.albums[1].photos, original)
  assert.deepEqual(
    visibleLibrary(snapshot.library).albums.map((a) => a.key),
    ['one', 'two'],
  )
})

test('Restoring albums preserves their order and separately removed photos', () => {
  const { snapshot, edit, ids } = draft()
  edit('create', null, { title: 'Three' })
  edit('remove', 'a')
  edit('deleteAlbum', null, { key: 'two' })
  edit('deleteAlbum')
  assert.deepEqual(
    snapshot.library.albums.map((a) => a.key),
    ['three'],
  )
  assert.throws(() => edit('create', null, { title: 'Two' }), /Deleted albums/)
  assert.throws(() => edit('reinstate', 'a'), { status: 400 })
  edit('restoreAlbum')
  edit('restoreAlbum', null, { key: 'two' })
  assert.deepEqual(
    snapshot.library.albums.map((a) => a.key),
    ['one', 'two', 'three'],
  )
  assert.equal(snapshot.deletedAlbums, undefined)
  assert.deepEqual(ids(), ['b', 'c', 'd'])
  edit('reinstate', 'a')
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
})

test('Album edits reject invalid moves, unknown keys, duplicate restores and deleting the last album', () => {
  const { snapshot, edit } = draft()
  for (const position of [-1, 2, null, '0', 0.5]) {
    assert.throws(() => edit('moveAlbum', null, { position }), { status: 400 })
  }
  for (const action of ['moveAlbum', 'deleteAlbum', 'restoreAlbum']) {
    assert.throws(() => edit(action, null, { key: 'unknown', position: 0 }), { status: 400 })
  }
  edit('deleteAlbum')
  assert.throws(() => edit('deleteAlbum', null, { key: 'two' }), /last one/)
  edit('restoreAlbum')
  assert.throws(() => edit('restoreAlbum'), { status: 400 })
  assert.deepEqual(
    snapshot.library.albums.map((a) => a.key),
    ['one', 'two'],
  )
})
