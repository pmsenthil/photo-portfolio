import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { parseUpload } from '../online/library.mjs'

// APP1 and APP13 from WebKit's canvas.toBlob('image/jpeg') on macOS.
// The source was a blank 480 × 300 canvas, with no camera or location data.
const webkit = Buffer.from(
  'ffe1004c4578696600004d4d002a00000008000187690004000000010000001a000000000003a00100030000000100010000' +
    'a002000400000001000001e0a0030004000000010000012c00000000ffed003850686f746f73686f7020332e30003842494d' +
    '04040000000000003842494d0425000000000010d41d8cd98f00b204e9800998ecf8427e',
  'hex',
)
const comment = Buffer.from('fffe0008736563726574', 'hex')
const insert = (image, at, extra) => Buffer.concat([image.subarray(0, at), extra, image.subarray(at)])
const jpeg = (width, progressive = false) =>
  sharp({ create: { width, height: (width * 5) / 8, channels: 3, background: '#446699' } })
    .jpeg({ progressive })
    .toBuffer()
function upload(...copies) {
  const form = new FormData()
  for (const bytes of copies)
    form.append('print', new Blob([bytes], { type: 'image/jpeg' }), 'print.jpg')
  return parseUpload(form)
}

test('Studio accepts Safari web copies and strips metadata without changing the encoded image', async () => {
  const small = await jpeg(480)
  const large = await jpeg(960)
  const safari = insert(small, 2, webkit)
  const meta = await sharp(safari).metadata()
  assert.ok(meta.exif && meta.iptc)
  const { photo, filesBySize } = await upload(safari, insert(large, 2, comment))
  assert.equal(photo.width, 960)
  assert.equal(photo.height, 600)
  assert.deepEqual(Buffer.from(filesBySize[0].bytes), small)
  assert.deepEqual(Buffer.from(filesBySize[1].bytes), large)
})

test('Studio preserves progressive scans and color profiles while removing private metadata', async () => {
  const image = await sharp(await jpeg(480))
    .withIccProfile('srgb')
    .jpeg({ progressive: true })
    .toBuffer()
  const scan = Buffer.from([0xff, 0xda])
  const second = image.indexOf(scan, image.indexOf(scan) + 2)
  assert.ok(second > 0)
  const { filesBySize } = await upload(insert(insert(image, second, comment), 2, webkit))
  assert.deepEqual(Buffer.from(filesBySize[0].bytes), image)
})

test('Studio still rejects malformed JPEGs, invalid sizes and multiple photos in one copy', async () => {
  const image = await jpeg(480)
  const marker = image.indexOf(Buffer.from([0xff, 0xc0]))
  const oversize = Buffer.from(image)
  oversize.writeUInt16BE(3001, marker + 7)
  for (const invalid of [
    Buffer.from('broken'),
    insert(image, 2, Buffer.from([0xff, 0xe1, 0xff, 0xff])),
    insert(image, 2, Buffer.from([0xff, 0xed, 0, 1])),
    image.subarray(0, -3),
    Buffer.concat([image, image]),
    oversize,
  ]) {
    await assert.rejects(upload(invalid), { status: 400 })
  }
  await assert.rejects(upload(image, image), { status: 400 })
})
