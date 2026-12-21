// Where note videos are kept. Videos are too big for the database, so on Azure they go to
// Azure Blob Storage, in a private container the server creates on first use. Turned on by
// AZURE_STORAGE_CONNECTION_STRING (from the storage account's Access keys page).
// Watching one goes through the website, which checks the access key and then hands the
// browser or phone a link to that one video that works for two hours.
//
// On your own computer, without Azure, videos are kept in a folder next to the database.
const fs = require('node:fs');
const path = require('node:path');

function videoStorageSettings(env = process.env) {
  const connectionString = (env.AZURE_STORAGE_CONNECTION_STRING || '').trim();
  if (!connectionString) return null;
  if (!/AccountName=/i.test(connectionString) || !/AccountKey=/i.test(connectionString)) {
    throw new Error('AZURE_STORAGE_CONNECTION_STRING is set, but it isn\'t the whole "Connection string" from the storage account\'s Access keys page (it should start DefaultEndpointsProtocol=https;AccountName=).');
  }
  return { connectionString, container: (env.VIDEO_CONTAINER || 'note-videos').trim().toLowerCase() };
}

function createBlobStore({ connectionString, container }) {
  const { BlobServiceClient, BlobSASPermissions } = require('@azure/storage-blob');
  const containerClient = BlobServiceClient.fromConnectionString(connectionString).getContainerClient(container);
  let ready = null;
  const ensure = () => (ready ||= containerClient.createIfNotExists().catch((e) => { ready = null; throw e; }));
  return {
    kind: 'Azure Blob Storage',
    async put(name, filePath, contentType) {
      await ensure();
      await containerClient.getBlockBlobClient(name).uploadFile(filePath, {
        blobHTTPHeaders: { blobContentType: contentType },
        blockSize: 4 * 1024 * 1024,
        concurrency: 4,
      });
    },
    // A read-only link to this one video, for two hours.
    async link(name) {
      return containerClient.getBlobClient(name).generateSasUrl({
        permissions: BlobSASPermissions.parse('r'),
        startsOn: new Date(Date.now() - 5 * 60 * 1000),
        expiresOn: new Date(Date.now() + 2 * 60 * 60 * 1000),
      });
    },
    async remove(name) {
      try {
        await containerClient.deleteBlob(name, { deleteSnapshots: 'include' });
      } catch (e) {
        if (e.statusCode !== 404) throw e;
      }
    },
  };
}

function createDiskStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => path.join(dir, name.replace(/[^A-Za-z0-9._-]/g, '_'));
  return {
    kind: 'this computer',
    async put(name, filePath) { await fs.promises.copyFile(filePath, file(name)); },
    link: null,
    file,
    async remove(name) { await fs.promises.rm(file(name), { force: true }); },
  };
}

module.exports = { videoStorageSettings, createBlobStore, createDiskStore };
