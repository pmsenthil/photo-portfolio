// Run only on the owner's computer. Never log or commit the key or put it in a URL.
import { randomBytes, createHash } from 'node:crypto'
import { writeFile, realpath } from 'node:fs/promises'
import path from 'node:path'
if (!process.argv[2]) throw Error('Choose a new private text file outside this checkout.')
const target = path.resolve(process.argv[2])
const parent = await realpath(path.dirname(target))
if (parent === process.cwd() || parent.startsWith(process.cwd() + path.sep))
  throw Error('Keep this file outside the checkout.')
const key = randomBytes(24).toString('base64url')
const sha256 = createHash('sha256').update(key).digest('hex')
await writeFile(
  target,
  [
    'PM Senthil Photography  |  Private Studio access',
    '',
    'Open https://pmsenthilphotography.com/studio/',
    'Copy just the line below into the Studio key field.',
    '',
    key,
    '',
    'Keep this key private. Anyone holding it can edit and publish the portfolio.',
    'Save it in a password manager. Use “Stay signed in” only on a personal device.',
    '',
    '1. Choose a collection or create a new album.',
    '2. Choose Add photograph, pick a picture, edit the title and save the draft.',
    '3. Check Preview draft, then return to Studio and choose Publish.',
    '4. Confirm the update and open the website to see it.',
    '',
    'Select a thumbnail to edit a caption or choose the cover. Edit profile changes the biography and contact email.',
    'Keep your original photographs backed up separately. Studio saves web copies.',
    '',
  ].join('\n'),
  { mode: 0o600, flag: 'wx' },
)
await writeFile(new URL('verifier.json', import.meta.url), JSON.stringify({ sha256 }) + '\n')
