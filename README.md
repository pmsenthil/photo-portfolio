# PM Senthil Photography

An Astro portfolio for PMSenthilkumar. The deployed site is static. Portfolio Studio runs on the photographer’s computer and saves changes into this repository.

## Edit photographs without writing code

On a Mac, open **Open Studio.command** and keep its Terminal window open. **Open Portfolio.command** opens the same preview on the homepage. If needed, install Node.js 24 with npm first. The first launch installs the packages in the lockfile. You can also start Studio on any platform from the repository root.

```sh
npm ci
npm run studio
```

Open [Studio](http://127.0.0.1:4380/_studio/) and [the local preview](http://127.0.0.1:4380/).

- Choose an album, or select **New album** and give it a title and description. Use **Edit album** to change its display name and description without changing its link.
- Choose **Add photograph**, pick a JPG, PNG, WebP or AVIF file under 80 MB, and enter a title and short description of what is in the frame. Check **Use as the album cover** to feature it on the homepage.
- Select a photograph to edit it later. Open **Optional place and camera details** to add information visitors may see. For a regional map marker, use a full US state or country name. Repeatedly selecting one marker cycles through its photographs.
- Choose **Edit profile** to update the biography, contact email or opening line.
- Choose **Save and rebuild preview** and refresh any open preview tabs. Allow time for the first build. Press Control+C in the Terminal window when finished.

Saving changes local files only. Review the preview before sharing changes through Git. Studio has no publish button and never commits, pushes or deploys.

## Photography and privacy

Studio writes a web copy up to 2,500 pixels on its longest side and strips embedded metadata. The selected original stays where it is. Keep archival originals outside the project or in the ignored `originals/` folder. Everything committed to this public repository, including any filenames, text and images under `src/assets/photos/`, can be seen online.

For manual additions, use web-sized, metadata-free images. Add a folder under `src/assets/photos/` to create an album. Folder names give stable, lowercase URLs. Keep the existing `Birds/` folder for `/gallery/birds/`. Numbered filenames set the order unless you choose a cover. Each optional `album.json` stores captions, titles, alternate text, cover and ordering. `profile.json` stores photographer details. Studio maintains these files for you.

The About text is an editable introduction based on the photographs. The original image labels are in the viewer’s details panel. Locations reflect the file labels and represent areas, never embedded camera coordinates. The two Nikon Z 8 labels come from the source images. All photography belongs to PMSenthilkumar.

## Develop and verify

Use Node.js 24 and npm. Run the following commands from the repository root.

```sh
npm ci
npm run dev       # Astro development server
npm run check     # Generate the catalog and check Astro/TypeScript
npm run build     # Generate the static site in dist/
npm test          # Test the built pages, images and links
npm run preview   # Serve the static build locally
```

Restart the development server after adding photos manually. The build prepares local fonts, responsive WebP images, small previews and the catalog. Keep the three published source JPEGs unchanged. The entries in `scripts/published.json` reproduce 21 existing image URLs from those JPEGs, checked against the published SHA-256 hashes. The gallery also reads the fourth JPEG in Birds.

The curved carousel uses WebGL 2 with a CSS fallback on phones, data saver or reduced motion. Use arrow keys, swipe or drag to browse. In the viewer, use I for details, + and - to zoom, and Escape to return. The index works without JavaScript. Map outlines come from US Atlas and World Atlas. Font licenses are copied alongside the fonts at build time.

## Hosting

Cloudflare Workers Builds watches this repository. Pushing to `main` starts a production deployment. Review changes on a separate branch first.

The `photo-portfolio` Worker uses `wrangler.jsonc` to run `npm run build` and serve only the static files in `dist/`. Astro supplies the custom 404 page. Studio runs locally on 127.0.0.1 and stays out of the public build. The security headers and crawler preferences are in `public/`.
