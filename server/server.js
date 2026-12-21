const path = require('node:path');
const os = require('node:os');
const { createApp } = require('./app');
const { sqlSettings } = require('./sql-config');
const { createPush, firebaseSettings } = require('./push');
const { visionSettings } = require('./vision');
const { videoStorageSettings, createBlobStore, createDiskStore } = require('./videos');

const port = Number(process.env.PORT) || 3000;
let sqlConnectionString;
try {
  sqlConnectionString = sqlSettings();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
let firebase = null;
try {
  firebase = firebaseSettings();
} catch (err) {
  // A mistake in the push settings shouldn't take the website down; it just runs without push.
  console.error(`${err.message} Push is off until it's fixed.`);
}
let vision = null;
try {
  vision = visionSettings();
} catch (err) {
  console.error(`${err.message} Photo analysis is off until it's fixed.`);
}
const accessKey = process.env.ACCESS_KEY || '';
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
// Videos: Azure Blob Storage when it's set up; on your own computer, a folder; on Azure
// without storage set up, off.
let videos = null;
let videoProblem = null; // why videos are off, for the About page; never the setting itself
try {
  const storage = videoStorageSettings();
  if (storage) videos = createBlobStore(storage);
} catch (err) {
  videoProblem = err.message;
  console.error(`${err.message} Videos are off until it's fixed.`);
}
const onAzure = Boolean(process.env.WEBSITE_SITE_NAME);

if (onAzure && !accessKey) {
  console.error('ACCESS_KEY is not set. Add it under Environment variables in the Azure portal; the server will not start without it on Azure.');
  process.exit(1);
}

if (!videos && !process.env.WEBSITE_SITE_NAME && !process.env.AZURE_STORAGE_CONNECTION_STRING) videos = createDiskStore(path.join(dataDir, 'videos'));

const app = createApp({ dataDir, sqlConnectionString, accessKey, push: createPush(firebase), vision: vision && { settings: vision }, videos, videoProblem });

app.listen(port, () => {
  console.log(sqlConnectionString ? 'Notes server running on Azure SQL.' : `Notes server running. Data is kept in ${dataDir}`);
  console.log(vision ? 'Photo analysis with Azure AI Vision is on.' : 'Photo analysis is off: set VISION_ENDPOINT and VISION_KEY to turn it on.');
  console.log(videos ? `Videos are kept in ${videos.kind}.` : 'Videos are off: set AZURE_STORAGE_CONNECTION_STRING to turn them on.');
  console.log(firebase ? 'Firebase push is on.' : 'Firebase push is off: phones get new notes instantly while the app is open, and every 15 minutes otherwise.');
  if (onAzure) return;
  console.log(`Open the website on this computer:  http://localhost:${port}`);
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
  for (const ip of addresses) {
    console.log(`Server address to type into the phone app:  http://${ip}:${port}`);
  }
});
