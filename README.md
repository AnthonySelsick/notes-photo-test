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
4. The note goes to the website by itself a moment after you save it. Refresh the website (it also refreshes itself every 10 seconds) and search there too.
5. Put the same address and key in the app on a second phone: it picks up the first phone's notes and photos.

## Auto sync

- Runs with Android's WorkManager, so it carries on with the app closed.
- Sends a note right after it's saved, and catches up when the app opens.
- Checks the website about every 15 minutes in the background (the shortest Android allows), and as soon as the phone is back online if a sync was waiting.
- If the website can't be reached it tries again with growing gaps.
- If the same note was changed on the phone and on the website, the phone's unsent change wins.
- **Sync automatically** in Server settings turns it off; **Sync now** still works.
- The phone asks the server for `GET /api/notes?since=<time>`, which lists what changed since then, oldest first.

## Tests

```
cd server
npm test
```

Covers saving with and without a photo, replacing a photo, updating a note sent twice, newest-first order, search (with `%`, `_` and `[` as plain characters), bad input, the access key and the website page. Set `TEST_SQL_CONNECTION_STRING` to run the same tests against SQL Server; the GitHub build does this on every push.

## What this test doesn't do yet

- One shared access key rather than personal sign-ins.
- The app still allows plain `http`, so it can reach a server on your own network. Azure gives the site `https`.
- Deleting a note, or removing its photo, doesn't sync.
- Another phone's notes arrive at the next check, not instantly. Instant updates would need push notifications (for example Firebase Cloud Messaging).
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
package.json       lets Azure App Service install and start the server from the repo root
server/
  server.js        starts the server and reads the settings
  app.js           API: GET /api/notes?q=, GET /api/notes?since=, GET /api/notes/:id, POST /api/notes, GET /photos/:id, access key
  db.js            picks Azure SQL or SQLite
  db-sqlserver.js  Azure SQL / SQL Server tables and queries
  db-sqlite.js     local SQLite tables and queries
  public/          the website (plain HTML, CSS and JavaScript)
  test/            server tests
```

The app's package name is `com.example.notesphoto`; change it before publishing anything.
