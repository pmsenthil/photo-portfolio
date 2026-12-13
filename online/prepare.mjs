import { cp, readFile, writeFile } from 'node:fs/promises'
const editor = {}
for (const file of ['index.html', 'editor.css', 'editor.js']) {
  editor[file] = await readFile('online/editor/' + file, 'utf8')
}
await writeFile('.online/editor.json', JSON.stringify(editor))
// Only client code and static images belong in public assets.
await cp('.online/client/_astro', 'dist/_astro', { recursive: true })
