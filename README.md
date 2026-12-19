# PM Senthil Photography

An Astro portfolio for PMSenthilkumar. The photographer can update the website directly from a phone, tablet or computer.

## Publish from the web

1. Open [Portfolio Studio](https://pmsenthilphotography.com/studio/) and enter the private Studio key. Choose **Stay signed in** only on a personal device.
2. Choose a collection or select **New album**. Choose **Add photos** and select one or more images. Review the titles, remove any extras and optionally mark one photo as the cover to feature it on the homepage.
3. Save the selection to your draft. Keep Studio open until it finishes. If an upload fails, the photos already saved stay in your draft. Retry the remaining files or close the dialog. Select a thumbnail to add a caption, screen reader description, place or camera details. Use **Edit album** for the collection and **Edit profile** for the biography, contact email and your Facebook, Instagram and YouTube pages. Paste a page link or just a username. The website shows each one as its logo beside your email, and an empty box hides that icon.

On the **Places** page, every town gets its own pin. Fill in a photo's **Place name** (the town, for example Avon or Salem) and **State and country for the map** (for example Connecticut, CT, Tamil Nadu, India or Norway). You can also type it all in Place name, like "Oslo, Norway". Spelling variations such as USA, UK or lowercase names work too. After you publish, the website looks up where that town is the first time someone opens Places, which takes a few seconds, and remembers it from then on. The right side of the page shows every photo that has a place. Choosing one zooms the map to where it was taken, and **View full screen** opens it large.

Album covers change by themselves every day at midnight (Connecticut time). Each album moves on to its next visible photo, in the order you've arranged, and starts again from the first after the last. An album with one photo keeps it as its cover. In Studio, the photo marked **Cover today** is the one showing now. Ticking **Make this the album cover from today** shows that photo today, and the rotation continues from it.

New photos uploaded through Studio get your logo watermark built in: centered, at about 15% strength. Only the web copies are stamped; the original file on your device is never changed. Older photos show the same logo as an overlay on the website.
4. To change the order within an album, drag a thumbnail or its **Move** handle. You can also select **Move** and enter a position. The first visible photo is the cover.
5. To take a photo out of the album, select **Remove** and confirm **Remove from album**. To undo it before publishing, expand **Removed photos** in the same album and choose **Restore**. If you remove the last photo in an existing public album, its link stays available with a “No photos yet” message. You can also hide the album in **Edit album**.
6. To reorder albums, drag the six-dot handle next to an album in **Collections**, or select the handle and enter a position. On a phone or tablet, open **Arrange albums** first. The order applies to the homepage, gallery and **Next collection** links. Moving an album keeps its web address and photo order.
7. To delete an album, select it and choose **Edit album → Delete album**. Check the album name and photo count before confirming. You can undo this under **Deleted albums → Restore** until you publish. Publishing takes the album page and its photos off the site. To temporarily take an album offline, use **Hide this album** instead.
8. Moves and deletions save to your private draft automatically. Open **Preview draft**. Return to Studio and select **Publish** and then **Publish to website** to make all saved changes public.
9. To undo the most recent publication, choose **Restore previous version**, review the draft and publish it. **Discard draft** removes all unpublished changes. Sign out after using a shared device.

The browser creates resized JPEG copies before uploading. Keep originals backed up separately. Place names, camera details, titles and captions you enter will become public when you publish. Hiding a photo takes it out of the gallery. It cannot recall copies someone already saved or remove files from Git history.

## Offline preview for developers

The original local editor still works separately. It changes local source files and never connects to the online Studio library. Use the website above to update the live collection.

On a Mac, open **Open Studio.command** and keep its Terminal window open. **Open Portfolio.command** opens the same preview on the homepage. If needed, install Node.js 24 with npm first. The first launch installs the packages in the lockfile. You can also start Studio on any platform from the repository root.

```sh
npm ci
npm run studio
```

Open [Studio](http://127.0.0.1:4380/_studio/) and [the local preview](http://127.0.0.1:4380/).

- Choose an album, or select **New album** and give it a title and description. Use **Edit album** to change its display name and description without changing its link.
- Choose **Add photograph**, pick a JPG, PNG, WebP or AVIF file under 80 MB, and enter a title and short description of what is in the frame. Check **Use as the album cover** to feature it on the homepage.
- Select a photograph to edit it later. Open **Optional place and camera details** to add information visitors may see. For a map marker, give the state and/or country, for example "Connecticut", "CT" or "Tamil Nadu, India". Repeatedly selecting one marker cycles through its photographs.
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

The `photo-portfolio` Worker runs `npm run build` for the static portfolio, then `npm run build:online` for the server renderer and Studio. The Astro templates are shared. Only `dist/` is served as static assets. The private bundle stays under `.online/`.

Cloudflare stores the online catalog, drafts, one previous publication, sessions and uploaded web copies in the SQLite-backed `Portfolio` Durable Object. The original catalog seeds the first edit. After the first publication the online library is authoritative, independent of the repository and local editor. Keep the existing Worker, class, binding, object name and migration history when updating code. Back up new work separately from Git.

The private key is generated outside the repository. Only the SHA-256 verifier belongs in `online/verifier.json`. To replace a lost or compromised key, run `node online/issue-key.mjs ../private-studio-key.txt` from the repository root with a new, private destination outside the repository. Deploy only the updated verifier. A changed verifier invalidates existing sessions. Keep the text file private and use a password manager.

To test online editing locally, use a separate, empty storage directory. In one terminal run the following command. In a second terminal run `node online/test.mjs`. The test uses a local-only key and performs a full publish and restore against the test database.

```sh
npx wrangler dev --local --ip 127.0.0.1 --port 4391 --persist-to "$(mktemp -d)" --var "STUDIO_TEST_SHA256:$(node -p "require('crypto').createHash('sha256').update('local-test-key').digest('hex')")"
```

## Bookings

Customers book at **pmsenthilphotography.com/book/**. The **Book** link is in the site menu, and the Contact page has a **Book a session** button. They choose an open date and start time on the calendar, say how many hours they need, and fill in their name, email, phone, type of event, and optionally the number of guests, how they heard about you, their preferred way to be contacted, the location and notes. Afterwards they see a reference number and buttons to add the requested time to Google, Apple or Outlook calendar. The page also says you're based in Connecticut and serve Connecticut, New York, New Jersey and Massachusetts, with Rhode Island on request.

In Studio, choose **Bookings** at the top. A number next to it shows how many new requests are waiting.

- **Requests:** **Accept** or **Decline** each new request. Each request shows its reference (like PM-3F9A2C), the customer's preferred way to be contacted, the number of guests, and how they heard about you. The **Email** and **Text** buttons open a ready-written message in your email or messages app (got your request, confirmation, declined with other open dates, or cancellation). Check it and press Send. If you don't answer a request within the number of days set under **Hours** (5 by default), its time opens up again, and the request moves to **Not answered in time**. You can still accept it if the time is free.
- **Calendar:** a month view of confirmed bookings (green), new requests (gold) and your own events (grey). Tap a day to see what's on, open a booking, remove an event, or **Block this whole day**.
- **My events:** add anything that makes you unavailable (other shoots, family plans, travel), either all day or for set hours. To block several days in a row, like a vacation, fill in **Last day**. Customers can't book those times.
- **Hours:** your usual hours for each day of the week, the notice you need, how far ahead people can book, the shortest and longest booking, travel time kept free between bookings, and the list of event types. Untick **Accept booking requests online** to pause booking.

Booking changes take effect right away. They don't use the photo draft or the Publish button. Times are Connecticut time.

On the Places map, after choosing a photo, use the **−** button (top right of the map) to zoom out step by step until you see the whole world, and **+** to zoom back in to the place.

## Visitors

In Studio, choose **Visitors** (next to Bookings) to see how many people visit your website. You'll see today, yesterday, the last 7, 30 or 90 days or the last year, and all time, plus:

- a bar chart of visitors each day
- the most viewed pages and albums
- where visitors came from (Google, Instagram, Facebook, other websites, or direct)
- countries
- devices (phone, tablet or computer)

Only you can see these numbers. The website counts visits itself, with no cookies and no outside tracking service, and it doesn't keep anyone's IP address. A person is counted once per day. Search-engine robots, link previews and your own visits while signed in to Studio are left out. Daily totals are kept for about 13 months.

## Search engines

The website tells search engines about every page and photo automatically. Each time you publish in Studio, Bing (which also powers Yahoo and DuckDuckGo) is told about the changes right away. Google finds pages through the sitemap, and it's fastest once the site is added to Google Search Console, which needs your Google sign-in. Album descriptions you write in Studio become the text Google shows under each album, so a short, specific description (for example "Wedding photography in Connecticut and New York") helps.

## Photo protection

Visitors can't right-click or long-press a photo to save it, can't drag photos out of the page, and can't save the page with Ctrl+S (Cmd+S on a Mac). Printouts leave the photos out. Each attempt shows a short note asking people to email you for permission. No website can stop screenshots, so the watermark on your photos is what protects them there.

## Automatic booking emails

Once connected to Resend (a free email-sending service, up to 100 emails a day), the website emails customers by itself:

- when they send a request ("we received your request", with their reference)
- when you press **Accept** (confirmation, with an Add to Google Calendar button)
- when you press **Decline** (a polite note with up to three other open dates)
- when you press **Cancel booking**

You also get an email about every new request. Emails come from bookings@pmsenthilphotography.com, and when customers reply, it goes to your own email. Each booking in Studio shows a ✓ for every email that went out. You can turn this off under Bookings → **Hours** ("Email customers automatically"). The Email and Text buttons still work for personal replies.

## Backups

In Studio, click **Download backup** at the top. Studio saves one .zip file to your Downloads folder with:

- **Albums:** every photo in a folder for its album, named by number and title (the largest web copy, up to 3000 pixels, watermarked)
- **Web sizes:** the smaller copies the website uses
- **backup.json:** all your album names, captions, places, profile and booking details

These are the website's copies, not your full-size originals, so keep backing those up separately. The backup includes your customers' names and contact details, so store it somewhere private, such as an external drive or a private cloud folder. Making a backup once a month, and after big changes, is a good habit.

## Your bookings in Google Calendar

Studio can show your blocked days, booking requests and confirmed bookings in your own Google Calendar. Set it up once:

1. In Studio, open **Bookings → Hours** and scroll to **Show in Google Calendar**. Click **Copy link**.
2. On a computer, open Google Calendar. Next to **Other calendars**, click **+**, then **From URL**.
3. Paste the link and click **Add calendar**. "PM Senthil Photography" appears under Other calendars, and on your phone too.

From then on, whatever you block in Studio and every booking shows up in Google Calendar automatically. Google checks for changes on its own schedule, usually within a day, so it isn't instant. Studio stays the place where customers' availability is decided. Keep the link private. If it's ever shared by mistake, click **Make a new link** and add the new one in Google Calendar.

