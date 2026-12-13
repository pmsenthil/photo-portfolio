import { createApp } from 'astro/app/entrypoint'
const app = createApp({ streaming: false })
export async function renderPage(route, library) {
  const req = new Request('https://pmsenthilphotography.com' + route)
  const response = await app.render(req, { locals: { library } })
  if (response.status !== 200) throw Error('Failed to render ' + route + ' (' + response.status + ')')
  return response.text()
}
