# CLAUDE.md — PM Senthil Photography

Standing instructions for any Claude session working on this repository. Read this file and `README.md` before doing anything. `README.md` is the photographer-facing guide; this file holds the working rules and architecture notes for developers. Keep both up to date, and don't duplicate one in the other.

## Who you are working for

- The owner is PMSenthilkumar, a photographer and not a software developer. Write in plain, friendly English. Explain *what changed for the website and for Studio*, not how the code works, unless he asks.
- Make the technical decisions yourself by reading the code. Ask him only about personal or visual preferences, sign-ins, money, or decisions that can't be undone.
- Implement the changes yourself. Never hand him code to paste, and never ask him to upload source files by hand.
- His son previously built the site with OpenAI Codex. Commits authored "Codex" are that work.

## What the site is

- Live site: https://pmsenthilphotography.com/ — a premium, immersive photography portfolio.
- Portfolio Studio (online admin): https://pmsenthilphotography.com/studio/ — he uses it every day to manage albums and photos. Improve it when asked. Never replace it with another CMS.
- Repo: https://github.com/pmsenthil/photo-portfolio (**public**). Production branch: `main`.

## Architecture in one page

| Piece | Where | Notes |
|---|---|---|
| Static portfolio | Astro 7 (`src/`), built by `npm run build` into `dist/` | `scripts/prepare.mjs` generates the fonts, responsive WebP images, previews and `src/lib/catalog.json` from `src/assets/photos/` |
| Online renderer + Studio | `online/` + `astro.online.mjs`, built by `npm run build:online` into `.online/` (private, never served as assets) | Uses the same Astro templates as the static site |
| Worker | `online/worker.mjs`, Worker name `photo-portfolio`, config `wrangler.jsonc` | Routes pages, `/studio/*` and `/media/*` through the Durable Object. Falls back to `dist/` assets if nothing has been published yet or the object fails |
| Data | SQLite-backed Durable Object class `Portfolio`, binding `PORTFOLIO`, object name `exhibition`, migration tag `photo-studio-v1` | Tables: `snapshots` (`live`, `draft`, `previous`, `last-upload`), `photos` (JPEG web copies as BLOBs by id+width), `sessions` |
| Studio logic | `online/library.mjs` (validation, edits, JPEG metadata stripping), `online/access.mjs` (key login, sessions, rate limit), `online/editor/` (browser UI) | The browser resizes photos into JPEG web copies before upload, and the server strips EXIF/XMP/IPTC without recompressing |
| Local (offline) Studio | `studio/server.mjs`, `npm run studio` → http://127.0.0.1:4380/_studio/ | Edits local repo files only. It has **no** connection to the live library |
| Public pages | `/`, `/gallery/`, `/gallery/<album>/`, `/places/`, `/about/`, `/contact/`, `/book/` | Carousel: `src/scripts/carousel.js` (WebGL 2 with a CSS fallback); viewer: `viewer.js`; smooth scroll: Lenis; map: d3-geo + topojson + us/world-atlas |

| Bookings | `online/booking.mjs` (class `Bookings`), public API `/book/api/availability?month=YYYY-MM` (GET) and `/book/api/request` (POST, same-origin JSON); Studio API `GET /studio/api/bookings`, `POST /studio/api/booking` with `kind` = `settings` / `event` / `remove-event` / `decide` / `delete`; page `src/pages/book.astro` + `src/scripts/book.js`; Studio UI is the Bookings dialog in `online/editor/` | Tables `booking_settings`, `bookings`, `busy` in the same Durable Object, created with `CREATE TABLE IF NOT EXISTS` (additive, no Wrangler migration needed). Later columns (`bookings.guests/heard/contact`, `busy.until`) are added in the constructor via `PRAGMA table_info` + `ALTER TABLE ADD COLUMN`, safe to repeat. Statuses: pending, confirmed, declined, cancelled, expired (pending older than `settings.expireDays`, set lazily by `expire()`). Reference = `PM-` + first 6 hex of the id (`reference()`). Times are Connecticut local: date string + minutes after midnight. Pending and confirmed bookings and `busy` events block the calendar, plus the travel buffer. Bookings bypass the photo draft and publish flow and are live immediately. `/book/*` is listed in `run_worker_first` in `wrangler.jsonc`. |

Booking bot protection (`online/humancheck.mjs`, class `HumanCheck`): the Book page gets `GET /book/api/ticket` (HMAC-signed `time.id.sig`, secret generated once and kept in table `site_secrets`, never in the repo) and solves a SHA-256 proof of work (`BITS` = 14 leading zero bits, ~0.1–0.5 s) in the background; `POST /book/api/request` must include `ticket` + `nonce`. Refused when the signature is wrong, the ticket is under 3 s or over 6 h old, the puzzle isn't solved, or the ticket was already used (table `used_tickets`, marked only after the booking is saved). Requests whose User-Agent matches `BOT` (from `visits.mjs`, includes "headless") are refused with 403. Existing honeypot, Origin check and rate limits still apply. Automated browser tests must set a normal user agent and wait 3 s before sending.

Private calendar link: `online/calendar.mjs` (`calendarFile`) makes an iCalendar feed of "My events" (busy table; all-day and multi-day as DATE events, timed ones in America/New_York with a VTIMEZONE) plus pending ("Request: …", TENTATIVE) and confirmed bookings (name, ref, place, phone, email, notes), from 60 days ago onward. Served at `/calendar/<32-hex code>.ics` (in `run_worker_first`, disallowed in robots.txt, 404 for any other code, `no-store`); the code lives in `site_secrets` as `calendar-feed`. The Studio bookings API returns `calendar` (the link); `POST /studio/api/booking {kind:'calendar-reset'}` makes a new code. Studio shows it under Bookings → Hours → "Show in Google Calendar" with Copy and "Make a new link". Google refreshes subscribed calendars on its own schedule (about 12–24 h); instant sync would need the Google Calendar API (declined by the owner, 2026-12-19).

Booking emails: `online/mail.mjs` (`Mailer`, `bookingMessage`, `render`) sends through Resend's REST API when the Cloudflare **secret** `RESEND_API_KEY` exists (set by the owner in the dashboard, never in the repo; `RESEND_URL` can point to a local stand-in for tests). From `bookings@pmsenthilphotography.com` (domain verified in Resend), reply-to = `profile.email`. On a public request (`waitUntil`): "received" to the customer + "owner" alert to `profile.email`. On Studio decide accept/decline/cancel (awaited): confirmed/declined (with up to 3 `otherDates`)/cancelled. Outcome only is stored per booking in `bookings.mailed` (JSON, additive column); Studio shows ✓/! per email and a banner (`mail` flag in the bookings API). Setting `emails` (default true, Hours tab) turns it off. Without the secret nothing is sent and the manual Email/Text buttons remain. Customer details go to Resend as the email processor (owner approved, 2026-12-17); never log them.

Backup: Studio's **Download backup** button (`downloadBackup()` in `online/editor/editor.js`) fetches `GET /studio/api/backup` (signed-in only: live/draft/previous snapshots, `bookings.export()` = settings + all bookings + events, and the list of stored photo ids/widths), then each web copy from `GET /studio/api/photo?id=&width=`, and builds a stored (uncompressed) .zip in the browser (own CRC32/ZIP writer, no library). Layout: `READ ME.txt`, `backup.json` (with a `files` map id → width → path), `Albums/<album>/<NN> <title>.jpg` (largest width), `Web sizes/<id>/<width>.jpg`. Photos only in the repo (seed `/_astro/` images) aren't in the zip. There is no restore button yet: restoring would be a careful one-off job from backup.json + files.

Visitor statistics: `online/visits.mjs` (class `Visits`), Studio API `GET /studio/api/visitors?days=7|30|90|365`, Studio UI is the Visitors dialog in `online/editor/`. Tables `visit_days` (daily views + visitors), `visit_counts` (day, kind = page/country/referrer/device, name, n), `visit_seen` and `visit_salt` (today only). Counted in `page()` after responding (`ctx.waitUntil`) for live pages only: GET, not bots/link previews/prefetch, not when the request carries a Studio session. A visitor = SHA-256 of a random daily salt + IP + user agent; salt and hashes are deleted the next day, so no IP is stored and visitors can't be linked across days. Country comes from `request.cf.country`, passed by the outer Worker as `X-PM-Country` (incoming header stripped). Totals older than 400 days are pruned. No cookies, so no consent banner needed. Pages served from the static fallback (before the first publication) aren't counted.

Search engines: every page has a description (given, else made from the title, else the site description from album titles + `serviceArea`), canonical URL, Open Graph + Twitter card, `robots` meta, and JSON-LD (`WebSite` + `LocalBusiness` with areaServed, sameAs social links) in `BaseLayout.astro`. The brand shows with spaces (`profile.brand` underscores replaced). `/sitemap.xml` is generated by the Durable Object from the live library (pages + image entries) and listed in `run_worker_first`; `public/robots.txt` points to it and disallows `/studio/` and `/book/api/`. On publish (production only) the Worker pings IndexNow (Bing, Yahoo, DuckDuckGo, Yandex…) with all page URLs; the key `e7824e0b08d066e0a5485d25620b2968` is public by design and served from `public/<key>.txt`. Google needs Search Console (owner's Google sign-in), not done in code. `public/.well-known/security.txt` gives a security contact.

Hosting is Cloudflare **Workers Builds**, which watches `main`. A push to `main` runs `npm run build && npm run build:online` and deploys to production automatically. Older notes that say "Cloudflare Pages" are out of date.

## Production data rules (most important)

The online library in the Durable Object is the **authoritative** photography catalog. Since the first Studio publication it has drifted far from the repo. For example, in Dec 2026 the live site had about 10 albums (Weddings, Celebrations, Cultural, Portraits, New Born & Kids, Special Occasions, Architecture, Travel, Flowers, Nature), while the repo holds only Birds, landscapes, portraits and street.

- Never assume GitHub has the current photo library, and never seed, reset or overwrite `live`, `draft` or `previous` from `src/lib/catalog.json`. `getSeed()` is used only when nothing is stored yet.
- Never rename or remove the `Portfolio` class, the `PORTFOLIO` binding, the `exhibition` object name or the existing migrations. A schema change needs an additive migration, a compatibility check against the existing snapshot JSON shape, a backup plan, and his approval.
- Code must keep reading old snapshots. New fields are optional and default sensibly, and existing photo ids and `/media/<id>/<width>.jpg` URLs stay valid.
- A Git revert rolls back **code only**, never his photos or text. For content, Studio's "Restore previous version" keeps one level of history.
- Customer booking data (name, email, phone, notes) is personal data: never log it, never commit it, never expose it outside the signed-in Studio API.
- Never run destructive tests or test logins against production. Use isolated local storage (see Testing).
- The only copy outside Cloudflare is whatever backup .zip the owner has downloaded from Studio. Treat any data-touching change with extra care.

## Privacy and secrets

- The repo is public. Never commit keys, tokens, `.env` files, private or unpublished photos, or originals (`originals/` is git-ignored).
- Studio key: only its SHA-256 goes in `online/verifier.json`. Changing the verifier signs out every session, so do it only on his request or for an approved security fix (`node online/issue-key.mjs <path outside repo>`).
- Never ask him to paste passwords, keys or tokens into chat. Point him to the official sign-in flow (GitHub, Cloudflare).
- Public web copies must stay free of metadata, and the site must never show precise GPS. Place fields are area names only.
- Never alter, AI-edit, crop or replace his photographs unless he asks. Keep the aspect ratio, sharpness and color. Never delete originals.
- Keep `scripts/published.json` and `test/published-sha256.json` intact. The three published source JPEGs reproduce 21 existing image URLs, and the Birds folder must keep serving `/gallery/birds/`.

## Design standards

- Dark gallery look: ink `#0c0d0d` background, paper `#f9f6ed` text, muted `#b1b1a9`. Newsreader (serif, used for titles and editorial text) and Instrument Sans (UI). Fonts are self-hosted. Tokens are in `src/styles/global.css`.
- Photography comes first, with editorial typography, restrained motion using the custom ease `cubic-bezier(0.19, 0.82, 0.19, 1)`, generous spacing, and subtle depth (the curved WebGL carousel).
- Always honor `prefers-reduced-motion` and data saver, keep keyboard, swipe and drag navigation working, and keep the JavaScript-free gallery index working.
- The CSP blocks third-party scripts, fonts and images (`public/_headers` and the `safe` headers in `worker.mjs`). Don't add CDNs. Bundle any new assets locally.
- Album pages (large photo and Index grid) and the full-screen viewer show every photo in a CSS "exhibition mount": white mat with a soft blue edge (end of `src/styles/gallery.css`; viewer sizing in `viewer.css` via `--ratio` set in `viewer.js`). The owner accepted a double frame on older photos that already have a frame baked in. Homepage carousel, album covers and About/Contact images are unframed.
- Logo watermark (`public/brand/watermark.png`, centered, 46% of photo width, 15% opacity (was 25% until 2026-12-15)). Studio stamps it into new uploads' web copies and sets `photo.stamped`. Photos without `stamped` get a CSS/JS overlay (`src/scripts/watermark.js`, `<img data-wm>` from `Print.astro`) on album pages, Index, viewer, homepage hero, About slideshow and CSS-fallback carousel; the WebGL carousel draws it into the texture (`ribbon.js`). Collections list thumbnails, Places and Contact images have no watermark.
- Album covers rotate daily (`src/lib/rotation.mjs`, mirrored as `coverToday()` in `online/editor/editor.js`): cover index = days since `album.coverDay` (set when a cover is chosen in Studio) or `ROTATION_START` (2026-12-15), modulo the number of visible photos, by Connecticut date. `exhibition()` adds `album.cover`, used by `featured` (homepage hero and About slideshow), the Collections carousel and list, and album share images. Album page photo order is unchanged. The rendered-page cache key includes the day. A new album gets `coverDay` = its creation day (and an empty album gets it when its first photo is uploaded), so it starts on its first photo; albums made before 2026-12-19 without `coverDay` count from `ROTATION_START`.
- Places map: one pin per distinct place+region. Town positions come from OpenStreetMap Nominatim, looked up server-side in the background (`online/geocode.mjs`, table `places`, at most one request a second, failures retried after 7 days, coordinates rounded to about 100 m) and passed to the page as `library.coords`. Until a position is known (and on the static fallback build) a pin sits at its state or country centroid. The page fits all pins, and selecting a place zooms the SVG viewBox to its region (`data-view`). Pins and labels keep the same size on screen, and only the selected pin shows its label. Layout: map and the selected photo's place details on the left, and a thumbnail gallery of every placed photo on the right (`.place-grid`, scrolls inside its column). Choosing a thumbnail selects it and zooms the map, and "View full screen" opens the viewer. On phones the map block is sticky at the top above the gallery (`.atlas` uses `overflow: clip` so sticky works). An OpenStreetMap credit shows once positions exist. Place text is read forgivingly by `src/lib/regions.mjs` (`resolveRegion`: comma parts read from the end, US state codes, country aliases like USA/UK, Indian states → India; a US state wins over a country). The geocoder spells out state codes, stores the search text in `places.query` (column added later, additive) so a miss is retried at once when the search text improves, and tries "town, country" if the full text isn't found. Zoom uses a country's largest polygon only (no Svalbard). Zoom buttons (`.map-zoom`, + and −) step the view 3× out around the chosen pin up to `data-world` (all countries except Antarctica, clamped to the clip extent) and back in to the pin's own `data-view`; buttons disable at either end. `GEOCODE_URL` can point to a local stand-in for tests.
- Photo protection (`src/scripts/protect.js`, started from `site.js`): right-click / long-press menu and dragging are blocked on photos (`img, canvas, picture, video, .print, .panorama, [data-open]`) with a short copyright note (`.protect-note`), Ctrl/Cmd+S is blocked, `-webkit-touch-callout: none` + `user-select: none` on images and canvases, and print hides all photos. Links elsewhere keep their normal right-click menu. Screenshots cannot be blocked by a website; the watermark covers those.
- Make targeted changes that fit the existing look. Don't redesign unrelated parts. Add no new frameworks, services or paid tools without his approval.

## Workflow for every request

1. At the start of a session, read this file and README, run `git status` and `git fetch`, check for uncommitted or unpushed work (never discard it without reviewing it), and sync with `origin/main`.
2. Work on a branch named `claude/<short-topic>`, never directly on `main`.
3. Read the relevant code, then make the smallest safe change.
4. Test it (below). For visual changes, check desktop (~1440px) and phone (~390px) widths, and look for console errors.
5. Show him a preview (screenshots, or a local preview) and explain the change in plain English, including any failed checks or limitations.
6. **Wait for his explicit approval before merging or pushing to `main`**, because that deploys to production.
7. After approval, merge to `main` and push, confirm that the Cloudflare build succeeded, then check the affected pages and Studio on the live site in read-only mode.
8. Update this file and README if something significant changed, and add a line to the change log below.

## Testing

```sh
npm ci
npm run check        # Astro + TypeScript
npm run build        # static site → dist/
npm test             # 55 node:test tests (booking tests use node:sqlite): built pages, images, links, Studio logic
npm run build:online # server renderer + Studio bundle → .online/
```

To test online Studio end to end, always against throwaway storage:

```sh
npx wrangler dev --local --ip 127.0.0.1 --port 4391 --persist-to "$(mktemp -d)" \
  --var "STUDIO_TEST_SHA256:$(node -p "require('crypto').createHash('sha256').update('local-test-key').digest('hex')")"
node online/test.mjs   # in a second terminal: full login/upload/publish/restore cycle
```

The test key works only on `127.0.0.1`. Wrangler is not in `package.json`, so `npx` fetches it.

## Known issues and limitations (as of 2026-12-15)

- Backups are manual: the owner downloads a .zip from Studio (Download backup). There is no automatic schedule and no restore button. Content history inside Studio is still one previous publication.
- Publish validation blocks a site with no visible albums or photos. Each snapshot's JSON is capped at about 6.5 MB.
- Bookings: automatic emails via Resend's free plan (100 a day, 3,000 a month) once the owner adds the `RESEND_API_KEY` secret; until then, and as a fallback, replies are mailto:/sms: links with ready-written text. The unmerged `claude/booking-gmail` branch (Gmail compose button) is on hold. Ideas parked for later: phone (web push) notifications, reading busy times from his Google or Apple calendar. Spam protection is a hidden honeypot field plus in-memory rate limits (5 requests per IP per hour, 60 per hour overall). The service area text lives in `src/site.config.ts` (`serviceArea`) and isn't editable in Studio.
- Rendered pages are cached in memory per Durable Object instance (16 entries). Publishing clears the cache.
- `.node-version` says 24, while `package.json` engines allow `>=22.23.4`. Both work.
- `npm ci` reports audit advisories that haven't been reviewed yet.
- The `codex/photography-exhibition` branch is fully merged into `main` (nothing pending).
- Pushing a `claude/*` branch makes Workers Builds try a non-production build, which fails (status `failure` on that commit). It is harmless. After a fast-forward merge, `main` has the same commit, so that old failure shows first. Wait for the newer check run that started after the push to `main` before judging the production deploy. Retries made on 2026-12-14 were unnecessary.

## Change log

- 2026-12-12 to 2026-12-14 (Codex): Astro exhibition, online Studio, multi-photo uploads, Safari JPEG handling, drag-and-drop ordering, removal and restore, album arranging and deletion with recovery.
- 2026-12-14 (Claude): Took over the project. Verified that check, build, 16 unit tests, the online build and the full online Studio test all pass, and that commit `a411541` is live. Added this file.
- 2026-12-14 (Claude): Studio → Edit profile gained optional Facebook and Instagram fields (`profile.facebook`, `profile.instagram`; normalized to https links on the network's own domain by `socialLink()` in `online/library.mjs`). `src/components/Social.astro` shows icon-only links in the footer, mobile menu and Contact page, hidden when empty. Older snapshots without these fields render unchanged.
- 2026-12-14 (Claude): Added `profile.youtube` (YouTube channel field). `Social.astro` now draws the official Facebook, Instagram (gradient) and YouTube logos in brand colors (outlines from Simple Icons, CC0) instead of the monoline icons.
- 2026-12-14 (Claude): Added the white-and-blue exhibition mount to album pages and the full-screen viewer (CSS only; photo files unchanged).
- 2026-12-14 (Claude): About page photo became a cross-fading slideshow of every visible album's cover (`featured`), with caption, counter and arrows; auto-advances every 5.5 s, pauses on hover/focus/hidden tab/open viewer, and stays still under reduced motion.
- 2026-12-14 (Claude): Album Index view fits on one screen on computers and tablets (≥681px): `site.js` picks the column count and `--cell-h` so all prints and titles fit below the heading, shrinking as photos are added (minimum 56px print height, then it scrolls). Phones keep the scrolling grid.
- 2026-12-14 (Claude): Whole album pages fit one screen on computers and tablets (`html.fit-album`): Gallery view shrinks `.album-frames` by the overflow (min 240px), Index view also reserves room for the collection links and footer; compact nav/footer spacing. Phones unchanged.
- 2026-12-15 (Claude): Logo watermark. Built into new Studio uploads (`stamped: true`), and shown as an overlay on existing photos everywhere the owner chose.
- 2026-12-15 (Claude): Watermark made more subtle: 15% opacity on the overlay, in the WebGL carousel and in new Studio uploads.
- 2026-12-15 (Claude): Booking system. Public /book/ calendar and request form; Studio Bookings dialog (requests accept/decline/cancel/delete, own events, weekly hours and settings); service-area note on Book and Contact; Book link in the menu. Default hours: Sun 9–21, Mon–Fri 17–21, Sat 9–22; 2 days notice; 60 min travel buffer.
- 2026-12-15 (Claude): Booking workflow: Studio month calendar; multi-day blocks; ready-written email and text replies (received, confirmed, declined with other open dates, cancelled); unanswered requests expire after `expireDays` (default 5); form asks guests, how they heard, and preferred contact; thank-you page shows the reference and Google/.ics calendar buttons.
- 2026-12-15 (Claude): Daily rotating album covers (next visible photo each day at midnight CT, wrapping around; one-photo albums unchanged; choosing a cover in Studio restarts the rotation from it). Studio shows "Cover today".
- 2026-12-15 (Claude): Places map: separate pins for each town (any country) using OpenStreetMap lookups, and zooming to the selected place's state or country. One place is still listed per photo.
- 2026-12-15 (Claude): Places layout: map on the left, gallery of placed photos on the right. Choosing a photo shows its place on the map. On phones the map stays at the top.
- 2026-12-15 (Claude): Places reads places typed any way ("Salem" + "Tamil Nadu, India", "Oslo, Norway", "CT", "USA"), retries earlier misses, and zooms to a country's mainland. Studio label now "State and country for the map".
- 2026-12-15 (Claude): Homepage intro (logo, name, tagline) now holds about 3.2 s and lifts away by about 4 s (was about 1 s / 2 s): `shutter` delay in `global.css`, `premiere` removal at 4.2 s in `public/start.js`; hero photo reveal and caption wait for it. Skip intro, Escape and reduced motion unchanged; still shown once per browser session.
- 2026-12-15 (Claude): Private visitor statistics in Studio (Visitors dialog): daily visitors and page views, top pages, sources, countries and devices; no cookies, no IPs stored, bots and the signed-in owner excluded.
- 2026-12-16 (Claude): Search and security: sitemap.xml with photos, robots.txt sitemap line (Studio and booking API excluded), page descriptions, Open Graph/Twitter tags, LocalBusiness structured data, IndexNow ping on publish, security.txt, `upgrade-insecure-requests`, `X-Permitted-Cross-Domain-Policies`, `browsing-topics=()`. Inline-script test now allows JSON-LD data blocks.
- 2026-12-16 (Claude): Places map zoom buttons: − zooms out in steps (country → region → continent → world) around the chosen place, + zooms back in to it.
- 2026-12-16 (Claude): Contact page: Book a session button is blue (#6cb2f0, lighter #a5d0f7 on hover) with black text (`.book-button.blue`, Contact only; the Book page's Send button is unchanged). Button and social logos sit in `.contact-actions` with an equal 40px visible gap between button, Facebook, Instagram and YouTube (logos wrap to their own row on phones).
- 2026-12-16 (Claude): Photo protection: no Save image menu (right-click or long-press), no dragging photos, no Ctrl/Cmd+S, photos left out of printouts, with a copyright note. Owner was told screenshots can't be blocked.
- 2026-12-17 (Claude): Spell check of the live site. Built-in wording was clean. Fixed: header logo text now reads "PM Senthil Photography" (space before the small "Photography"; aria-label without underscore) and albums without a description get "<Album> by PMSenthil Photography. Based in Connecticut…" instead of "<Album> photography by …". Typos in Studio content (titles, alt text, descriptions, bio) were listed for the owner to fix in Studio.
- 2026-12-17 (Claude): Automatic booking emails through Resend (free plan): request received (customer) + new-request alert (owner), confirmation with Google Calendar button, decline with other open dates, cancellation. Studio shows a banner, ✓/! per email, and an on/off switch in Hours. Needs the owner's Resend domain setup and the `RESEND_API_KEY` secret in Cloudflare.
- 2026-12-18 (Claude): Menu order is now Collections, Places, Book Me, Contact, About (`Header.astro`); the Book link reads "Book Me" (page address unchanged, /book/).
- 2026-12-18 (Claude): Studio Download backup button: one .zip with every photo web copy (largest size filed by album and title, smaller sizes by id) plus backup.json (published, draft and previous versions, profile, places, booking settings, bookings and events). Signed-in only; built in the browser.
- 2026-12-18 (Claude): Booking form bot protection: invisible signed ticket + small puzzle solved in the background, refused if sent within 3 s, reused, forged or unsolved, and known robot programs refused. Search engines still crawl the site normally.
- 2026-12-19 (Claude): Private calendar link for Google Calendar (Bookings → Hours): blocked days and times, booking requests and confirmed bookings; copy button and "Make a new link". Google updates it on its own schedule, usually within a day.
- 2026-12-19 (Claude): New albums start their daily cover rotation with their first photo on the day they're created (or the day their first photo is added). Existing albums unchanged; Sports kept counting from Dec 15 until the owner picks a cover.
- 2026-12-19 (Claude): Studio's cover tick box now follows today's rotating cover. Ticking makes a photo today's cover even if it is already first (no reorder then); unticking today's cover moves today's cover to the next photo (`coverDay` shifted, order unchanged).
- 2026-12-19 (Claude): The email address is no longer shown as text anywhere. A Gmail logo (mailto link, first in `Social.astro`, shown whenever `profile.email` is set) replaces it in the footer, phone menu and Contact page; the Contact copy button was removed; the Book page says "email me" as a link. Contact meta description no longer includes the address. The address stays in the mailto links and JSON-LD.
- 2026-12-19 (Claude): Text message and WhatsApp logos. Studio → Edit profile has "Mobile number for text messages" (`profile.sms`) and "WhatsApp number" (`profile.whatsapp`), tidied by `phoneNumber()` in `online/library.mjs` to +<digits> (10 digits = US +1). `Social.astro` shows them after Gmail as `sms:` and `https://wa.me/<digits>` links (WhatsApp outline from Simple Icons, CC0; the text bubble is a generic drawing). Hidden when empty. Contact sentence lists the ways that are set. Phone logo row spacing tightened under 520px.
