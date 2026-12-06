# Photo Portfolio

A fast, static photography site built with [Astro](https://astro.build). There's no server or database, so there's very little to attack.

## Quick start

```bash
npm install
npm run dev        # http://localhost:4321
```

## Adding photos

1. Export web copies (JPG, about 2500px on the long side) with **location and EXIF metadata removed**.
2. Put them in an album folder, for example `src/assets/photos/landscapes/`.
3. Name files descriptively, for example `01-misty-ridge-at-dawn.jpg`. The leading number sets the order, and the rest becomes the image's alt text.
4. The first photo in each album becomes its cover on the home page.

## Adding an album

1. Create a folder: `src/assets/photos/<slug>/`
2. Add an entry to `albums` in `src/site.config.ts`.

## Build and deploy

```bash
npm run build      # outputs static files to dist/
npm run preview    # test the production build locally
```

Cloudflare Pages settings: build command `npm run build`, output directory `dist`.

## Security notes

- `public/_headers` sets security headers (CSP, HSTS, etc.) on Cloudflare Pages or Netlify.
- Full-resolution originals never leave your computer. Keep them in `originals/`, which is git-ignored, or outside the repo entirely.
- Dependabot (`.github/dependabot.yml`) opens pull requests for security updates.
