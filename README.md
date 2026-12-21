# Notes and Photos (test build)

A small trial of a phone app plus a website:

- **Android app** (`android/`): write a note, take or choose a photo, and keep them in a searchable list stored in SQLite on the phone. It opens on a home page with recent notes and shortcut tiles, has a side menu (Home, All notes, New note, Photo note, Sync now, Server settings, About), and syncs with the server by itself: a note goes up as soon as it's saved, and notes from other phones come down.
- **Server and website** (`server/`): a small Node.js server that receives the notes and photos, keeps them in a database, and serves a website where you can browse and search them. On Azure the database is Azure SQL; on your own computer it's a local SQLite file.

## How it fits together

```
Phone (SQLite)  --Sync-->  Server (Azure SQL, or SQLite locally)  <--  Website in any browser
```

A website can't read the SQLite file inside a phone, so the phone sends a copy of each note to the server and the website reads from there. Each note keeps the same id on the phone and the server, so sending it twice is harmless.

## Get the app on your phone (no computer needed)

Every push to `main` builds the APK on GitHub and puts it on this repo's **Releases** page as `notes-photo.apk` under "Latest test build". On your phone, open the repo in a browser while signed in to GitHub, tap **Releases**, tap `notes-photo.apk`, then open the download and allow installs from your browser when Android asks.

## Run the website on Azure

The server reads two settings:

| Setting | What it is |
|---|---|
| `AZURE_SQL_CONNECTION_STRING` | The database's "ADO.NET (SQL authentication)" connection string from the Azure portal, with the password filled in. Notes and photos are both stored there; the tables are created on first use. |
| `ACCESS_KEY` | A passphrase you make up. The phone app sends it, and the website asks for it once per browser. On Azure the server won't start without it. |

A connection string added under **Connection strings** in the portal (any name, type SQLAzure) works too, in place of `AZURE_SQL_CONNECTION_STRING`.

If pasting the long connection string is awkward (on a phone, say), leave it out and add four short settings instead:

| Setting | What it is |
|---|---|
| `AZURE_SQL_SERVER` | The SQL server's name, such as `ant-notes-sql` (the `.database.windows.net` part is optional) |
| `AZURE_SQL_DATABASE` | The database's name |
| `AZURE_SQL_USER` | The server admin login |
| `AZURE_SQL_PASSWORD` | That login's password |

Azure App Service runs the site straight from this repo: the `package.json` at the top installs the server and `npm start` runs it. Check that it's working at `https://<your-app>.azurewebsites.net/api/health`, which reports whether the database is reachable.

The free Azure SQL database pauses when it's idle, so the first visit after a quiet spell can take up to a minute; the website retries by itself.

## Run the server on your own computer

1. Install Node.js 24 LTS from nodejs.org (22.13 or newer also works).
2. In a terminal:

   ```
   cd server
   npm install
   npm start
   ```

3. Open http://localhost:3000 to see the website.
4. The terminal also prints a line like `Server address to type into the phone app: http://192.168.1.20:3000`. If Windows asks whether to allow Node.js on private networks, allow it, or the phone can't reach the server.

Without `AZURE_SQL_CONNECTION_STRING` the data is kept in `server/data/notes.db`; delete that folder to start again. Without `ACCESS_KEY` anyone on your network can use it.

## Build the app yourself (optional)

You need Android Studio (the current version from developer.android.com/studio).

1. In Android Studio choose **Open** and pick the `android` folder. Let it finish syncing; the first time it downloads the Android SDK and libraries.
2. Either:
   - **Run on your phone:** turn on Developer options and USB debugging on the phone, plug it in, pick it at the top of Android Studio and press **Run**, or
   - **Make an APK file:** choose **Build > Build App Bundle(s) / APK(s) > Build APK(s)**. The file is `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and open it; Android asks you to allow installs from that source.
   - **Emulator:** press **Run** with an emulator selected. In the app, the server address is then `http://10.0.2.2:3000`.

If Android Studio offers to update the Gradle plugin or library versions, that's fine to accept.

## Try it

1. In the app, open the menu (top left), tap **Server settings**, and enter the website address (your Azure site's https address, or the one your computer prints) and the access key, if the server has one.
2. Tap **New note** or **Photo note** on the home page, type something, add a photo, then **Save**.
3. Open **All notes** and use the search box to filter the list. Notes not sent yet say "not sent yet".
4. The note goes to the website by itself a moment after you save it, and shows up there at once. Notes added on the website come to the phone the same way.
5. Put the same address and key in the app on a second phone: it picks up the first phone's notes and photos.

## Add notes on the website

- **New note** (top of every page, and in the menu) opens a form for the text and an optional photo.
- Add a photo by dragging it onto the box, pasting it, or clicking (on a phone, tapping lets you take one with the camera or pick one).
- Big pictures are shrunk to 1600 px in the browser before they're sent, the same size the app uses.
- The note reaches the phones at once through live updates and push, and otherwise on their next sync.

## Photo recognition and GPS

- In the app (0.7 and later), every photo is looked at on the phone with Google ML Kit image labelling, which says what's in it, like "Dog, Grass, Pet". It runs on the phone, works offline and costs nothing: no Azure resource or key.
- The description shows under the photo and can be corrected before saving. It's stored with the note (`description` column, on the phone and on the website) and is searchable in both.
- Where the photo was taken is stored as `latitude` and `longitude`:
  - **Take photo** uses the camera's own GPS tags, or else where the phone is right then. The app asks once for location permission, on the first photo; saying no just means no location.
  - **Choose photo** uses only the photo's own GPS tags, since an old photo may be from somewhere else. Android's photo picker often removes them.
- Photos added on the website, and photos saved before 0.7, are described by the phone on its next sync, and the description goes back to the website.
- On the website, the description shows as tags on each note and in the note viewer, with a **Location** row that opens the spot in Google Maps.
- The website creates the new columns itself on start. API: `POST /api/notes` takes optional `description`, `latitude` and `longitude` (two empty values remove the location), and notes come back with them.

## Voice, more photos, videos, follow-ups, PDF and deletes (app 0.11)

- **Speak a note:** the microphone in the note box (app) or **Speak** on New note (website, in Chrome or Edge) types what you say. On the phone this is Android's own speech typing from the Google app, so it's free and needs no Azure; the sound itself isn't kept.
- **More photos and videos:** under **More photos and videos**, add from the gallery, take a photo, or record a video (the app stops recording after a minute). The website takes them on New note, or with **Add photos or videos** in a note. The first photo stays the note's main photo (the one Vision reads); the rest show as thumbnails. Removing one removes it everywhere.
- **Videos:** kept in **Azure Blob Storage**, not the database. The phone sends videos on Wi-Fi only, unless **Send videos on mobile data** is on in Server settings. Up to 250 MB each. Videos play on the website and in the app through a link that works for two hours.
- **Follow-ups:** switch on **Follow up** in a note and pick a date and time; tick **Done** when it's done. The phone shows a notification when it's due (it asks once to allow notifications). The Notes page has a **Follow-ups** chip, and the website a **Follow-ups** filter, soonest first. Synced both ways.
- **Share as PDF:** the share button on a note (app) makes a PDF with the text, category, dates, location and photos, and opens the share sheet. On the website, the printer button in a note prints it or saves it as a PDF.
- **Deletes that sync:** deleting a note on the phone deletes it on the website at the next sync, and deleting on the website (bin button in a note) deletes it on phones. A note changed on a phone before it heard about the delete comes back, since that change is newer.

Set up video storage once (the server runs without it; videos are turned down until it's there):
1. In the Azure portal, **Create a resource**, search for **Storage account**, and create it in the same resource group as the web app: a unique name in lower-case letters and digits, region **South Africa North**, performance **Standard**, redundancy **Locally-redundant storage (LRS)**. The defaults on the other tabs are fine.
2. Open the storage account, then **Security + networking > Access keys**. Next to **Connection string** under key1, choose **Show** and copy it.
3. Open the web app, then **Settings > Environment variables**, add `AZURE_STORAGE_CONNECTION_STRING` with that value, and **Apply**. The site restarts, creates a private `note-videos` container by itself, and the About page shows **Videos: On**.

API: `DELETE /api/notes/:id`, `GET /api/deletions?since=`, `POST /api/notes/:id/media` (fields `mediaId`, `createdAt`, file `file`), `DELETE /api/notes/:id/media/:mediaId`, `GET /media/:mediaId`. `POST /api/notes` also takes `dueAt` (ms, empty for none) and `done` (1 or 0). Notes carry `dueAt`, `done` and `media`.

## Categories

- Each note can be filed under one category, like **Midrand building**, **Home** or **Doornfontein buildings** (those three are there from the start). **New category…** adds another, on the phone or the website. Notes from before have no category.
- **In the app (0.10 and later):** pick the category under the note text when writing or editing. A new note starts in the category used or looked at last. On the Notes page, the chips under the search box show one category at a time, with how many notes each has, or **No category**.
- **On the website:** pick it on **New note**, or change it in a note's viewer. **All notes** has a **Category** filter on the left with counts.
- Categories sync both ways like the rest of the note, and search finds notes by their category's name too. "home" and "Home" count as the same category.
- Stored in the `category` column of `notes` (added by the server on start). API: `POST /api/notes` takes `category` (empty for none; left out keeps it), `GET /api/notes?category=Home` lists one category (`?category=` for none), and `GET /api/categories` lists those in use with counts.

## Photo analysis (Azure AI Vision)

When it's set up, the website sends each photo to Azure AI Vision once and keeps what it finds. Phones (0.8 and later) get the caption, and 0.9 and later also get the text and counts, on their next sync.

- **Caption:** a sentence about the photo, like "A dog lying on the grass" (`caption` column).
- **Text in the photo:** printed and handwritten text, read with OCR (`photo_text` column). The website and the app both search it.
- **Objects:** things in the photo with where they are, like "dog" and "car ×2".
- **People:** how many people, with where each one is.
- **Details:** short sentences about parts of the photo (dense captions), each with where it is.
- **Smart crop:** the most important part of the photo, used to frame the thumbnails on the website.

Everything other than the caption and text is kept as JSON in the `vision` column, with positions as fractions of the photo's size. The website's viewer lists it all under **In the photo**, and **Show boxes** draws the objects, people and text over the photo; pointing at a detail highlights its part of the photo. All columns are added by the server itself on start.

- Azure counts each of the 6 features as one transaction, so each photo uses 6 of the free tier's 5,000 a month (about 830 photos a month), and the calls are spaced about 19 seconds apart to stay under its 20 a minute. New photos are analysed right after they arrive; photos already there are worked through in the background.
- It's off until two settings are added to the web app: `VISION_ENDPOINT` and `VISION_KEY`. The About page shows **Photo analysis: On** once it works.
- Captions and details only work in some Azure regions (West Europe, North Europe, France Central, East US, West US, Southeast Asia, East Asia, Korea Central), not South Africa North. West Europe offers all six. If a region turns one down, the server leaves that one out, carries on with the rest, and the About page says which.
- Microsoft is retiring Azure AI Vision image analysis on 25 September 2028. The code for it is all in `server/vision.js`, so it can be swapped for another service then.

Set it up:
1. In the Azure portal, **Create a resource**, search for **Computer Vision**, and create it in the same resource group as the web app, region **West Europe**, pricing tier **Free F0** (5,000 transactions a month, about 830 photos).
2. Open the new resource, then **Keys and Endpoint**. Copy the **Endpoint** and **KEY 1**.
3. Open the web app, then **Settings > Environment variables**, and add `VISION_ENDPOINT` (the endpoint) and `VISION_KEY` (the key). **Apply** and confirm; the site restarts.

## Audit log

- The website keeps an `audit` table (created by itself on start, like the others) with one row for every note added or changed, from a phone or the website, and every sign-in, failed sign-in and sign-out on the website.
- Each row says when, what, which note (with the start of its text), where from (phone or website), which device (the phone's make and model, or the browser), the IP address, and what changed (text, photo added or replaced).
- A note sent again with nothing changed (a retry) isn't logged. A phone resending the same photo with an edit counts as a text change only, and the photo isn't stored again.
- On the website: **Maintenance > Audit log**, with filters, **Load more** and **Export CSV**. On a phone screen the table turns into cards.
- In the app (0.6 and later): menu > **Maintenance > Audit log**.
- API: `GET /api/audit?limit=&before=&action=&source=`, newest first. `before` is a row id for paging; `action` can list several, like `signin,signin_failed`.
- The log starts from this update, so earlier changes aren't in it.

## Auto sync

- Runs with Android's WorkManager, so it carries on with the app closed.
- Sends a note right after it's saved, and catches up when the app opens.
- Checks the website about every 15 minutes in the background (the shortest Android allows), and as soon as the phone is back online if a sync was waiting.
- If the website can't be reached it tries again with growing gaps.
- If the same note was changed on the phone and on the website, the phone's unsent change wins.
- **Sync automatically** in Server settings turns it off; **Sync now** still works.

## Instant updates

- **While the app or website is open:** each keeps a connection to `GET /api/events` (Server-Sent Events). When a phone saves a note, the website tells every open app and browser at once, and they fetch it. Nothing to set up.
- **With the app closed:** the website sends a Firebase Cloud Messaging push, which wakes the app to sync. The push only says "sync now"; the note itself is fetched from the website with the access key. This needs a free Firebase project, set up once:
  1. Go to the Firebase console (console.firebase.google.com), sign in with a Google account and add a project. Google Analytics isn't needed.
  2. In the project, add an **Android** app with the package name `com.example.notesphoto`. Download `google-services.json`; skip the remaining steps of that page.
  3. In this GitHub repo, open the `android/app` folder, choose **Add file > Upload files**, drop in `google-services.json` and commit. GitHub builds a new APK with push on. This file identifies the app and isn't a password.
  4. In Firebase, open **Project settings > Service accounts** and choose **Generate new private key**. This file *is* a secret: keep it off GitHub and out of chats.
  5. In the Azure portal, open the web app, then **Settings > Environment variables**, and add `FIREBASE_SERVICE_ACCOUNT` with the whole contents of that key file as the value (open it in Notepad, select all, copy). If one long value won't paste, add three settings instead, copied from the file: `FIREBASE_PROJECT_ID` (project_id), `FIREBASE_CLIENT_EMAIL` (client_email) and `FIREBASE_PRIVATE_KEY` (private_key: everything between its quote marks). Apply, and let the site restart.
  6. Check `/api/health` on the website: it says `"push":true`. Install the new APK; Server settings then says notes arrive "even with the app closed".
- Live updates go out from the one website instance a phone is connected to. With several Azure instances, the push still reaches every phone.
- The phone asks the server for `GET /api/notes?since=<time>`, which lists what changed since then, oldest first.

## Tests

```
cd server
npm test
```

Covers saving with and without a photo, the audit log, replacing a photo, updating a note sent twice, newest-first order, search (with `%`, `_` and `[` as plain characters), bad input, the access key and the website page. Set `TEST_SQL_CONNECTION_STRING` to run the same tests against SQL Server; the GitHub build does this on every push.

## What this test doesn't do yet

- One shared access key rather than personal sign-ins.
- The app still allows plain `http`, so it can reach a server on your own network. Azure gives the site `https`.
- Deleting a note, or removing its photo, doesn't sync.
- New notes sync quietly; the phone doesn't show a notification for them.
- No paging, so it's meant for hundreds of notes, not millions.

## Moving towards the real build

- **GitHub:** `.github/workflows/build.yml` builds the APK and runs the server tests on every push, once this folder is in a GitHub repo.
- **Photos** are stored in Azure SQL to keep this test to one database. For many photos, Azure Blob Storage is the usual home.
- **Sign-in:** personal accounts, for example with Microsoft Entra ID, in place of the shared access key.

## Files

```
android/                         Android app (Kotlin, Jetpack Compose)
  app/src/main/java/.../MainActivity.kt   screens: list, search, add/edit, server address
  app/src/main/java/.../NoteDb.kt         SQLite table and search on the phone
  app/src/main/java/.../Photos.kt         camera/gallery photos, rotated and shrunk to 1600 px
  app/src/main/java/.../SyncClient.kt     sends unsent notes and fetches what changed on the server
  app/src/main/java/.../AutoSync.kt       background sync with WorkManager, and the sync settings
  app/src/main/java/.../LiveUpdates.kt    instant updates while the app is open
  app/src/main/java/.../Push.kt           Firebase push for when the app is closed
  app/src/main/java/.../AuditScreen.kt    the audit log screen
  app/src/main/java/.../PhotoInfo.kt      what's in a photo (ML Kit, on the phone) and where it was taken
package.json       lets Azure App Service install and start the server from the repo root
server/
  server.js        starts the server and reads the settings
  live.js          live updates for open apps and browsers
  push.js          Firebase push, on when the Firebase settings are there
  vision.js        photo captions with Azure AI Vision, on when the Vision settings are there
  app.js           API: GET /api/notes?q=, GET /api/notes?since=, GET /api/events (live), GET /api/notes/:id, POST /api/notes, GET /api/audit, GET /photos/:id, access key
  db.js            picks Azure SQL or SQLite
  db-sqlserver.js  Azure SQL / SQL Server tables and queries
  db-sqlite.js     local SQLite tables and queries
  public/          the website (plain HTML, CSS and JavaScript)
  test/            server tests
```

The app's package name is `com.example.notesphoto`; change it before publishing anything.
