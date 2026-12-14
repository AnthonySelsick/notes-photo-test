# Notes and Photos (test build)

A small trial of a phone app plus a website:

- **Android app** (`android/`): write a note, take or choose a photo, and keep them in a searchable list stored in SQLite on the phone. A **Sync** button sends new and changed notes to the server.
- **Server and website** (`server/`): a small Node.js server that receives the notes, keeps them in its own SQLite file with the photos in a folder, and serves a website where you can browse and search them.

## How it fits together

```
Phone (SQLite)  --Sync-->  Server (SQLite + photos folder)  <--  Website in any browser
```

A website can't read the SQLite file inside a phone, so the phone sends a copy of each note to the server and the website reads from there. Each note keeps the same id on the phone and the server, so sending it twice is harmless.

## Get the app on your phone (no computer needed)

Every push to `main` builds the APK on GitHub and puts it on this repo's **Releases** page as `notes-photo.apk` under "Latest test build". On your phone, open the repo in a browser while signed in to GitHub, tap **Releases**, tap `notes-photo.apk`, then open the download and allow installs from your browser when Android asks.

## 1. Start the server (on your computer)

1. Install Node.js 24 LTS from nodejs.org (22.13 or newer also works).
2. In a terminal:

   ```
   cd server
   npm install
   npm start
   ```

3. Open http://localhost:3000 to see the website. It starts empty.
4. The terminal also prints a line like `Server address to type into the phone app: http://192.168.1.20:3000`. Keep that for step 3. If Windows asks whether to allow Node.js on private networks, allow it, or the phone can't reach the server.

The data is kept in `server/data/` (`notes.db` and an `uploads` folder). Delete that folder to start again.

## 2. Build and install the app

You need Android Studio (the current version from developer.android.com/studio).

1. In Android Studio choose **Open** and pick the `android` folder. Let it finish syncing; the first time it downloads the Android SDK and libraries.
2. Either:
   - **Run on your phone:** turn on Developer options and USB debugging on the phone, plug it in, pick it at the top of Android Studio and press **Run**, or
   - **Make an APK file:** choose **Build > Build App Bundle(s) / APK(s) > Build APK(s)**. The file is `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and open it; Android asks you to allow installs from that source.
   - **Emulator:** press **Run** with an emulator selected. In the app, the server address is then `http://10.0.2.2:3000`.

If Android Studio offers to update the Gradle plugin or library versions, that's fine to accept.

## 3. Try it

1. Phone and computer on the same Wi-Fi.
2. In the app, tap the gear icon and enter the server address from step 1.
3. Tap **New note**, type something, tap **Take photo** or **Choose photo**, then **Save**.
4. Use the search box to filter the list. Notes not sent yet say "not sent yet".
5. Tap **Sync**. Refresh the website (it also refreshes itself every 10 seconds) and search there too.

## Tests

```
cd server
npm test
```

Covers saving with and without a photo, updating a note sent twice, newest-first order, search (including `%` and `_` as plain characters), bad input and the website page.

## What this test doesn't do yet

- No sign-in: anyone on your network who knows the address can view and add notes. Only run it on a network you trust.
- Plain `http`, not `https`. The app allows this only so it can reach a server on your own network.
- Sync only goes from phone to server. Deleting a note on the phone, or removing its photo after it was sent, doesn't change the website.
- No paging, so it's meant for hundreds of notes, not millions.

## Moving towards the real build

- **GitHub:** `.github/workflows/build.yml` builds the APK and runs the server tests on every push, once this folder is in a GitHub repo.
- **Azure:** Azure App Service can run this Node.js server as it is. `server/db.js` is the only file that talks to the database, so moving to Azure SQL means replacing that file; photos would move to Azure Blob Storage.
- **Sign-in and https** would come next, for example Microsoft Entra ID with the App Service's own https address.

## Files

```
android/                         Android app (Kotlin, Jetpack Compose)
  app/src/main/java/.../MainActivity.kt   screens: list, search, add/edit, server address
  app/src/main/java/.../NoteDb.kt         SQLite table and search on the phone
  app/src/main/java/.../Photos.kt         camera/gallery photos, rotated and shrunk to 1600 px
  app/src/main/java/.../SyncClient.kt     sends unsent notes to the server
server/
  server.js        starts the server and prints the addresses
  app.js           API: GET /api/notes?q=, GET /api/notes/:id, POST /api/notes
  db.js            server-side SQLite (built into Node)
  public/          the website (plain HTML, CSS and JavaScript)
  test/            server tests
```

The app's package name is `com.example.notesphoto`; change it before publishing anything.
