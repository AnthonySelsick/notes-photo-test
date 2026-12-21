// Azure SQL (or any SQL Server 2016+). Notes and their photos are kept in two tables,
// created on first use. The connection string is the "ADO.NET (SQL authentication)"
// one from the Azure portal, with the password filled in.
const sql = require('mssql');

const SCHEMA = `
IF OBJECT_ID(N'dbo.notes', N'U') IS NULL
  CREATE TABLE dbo.notes (
    id          NVARCHAR(64)  NOT NULL CONSTRAINT PK_notes PRIMARY KEY,
    [text]      NVARCHAR(MAX) NOT NULL,
    created_at  BIGINT        NOT NULL,
    received_at BIGINT        NOT NULL
  );
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_notes_created_at')
  CREATE INDEX IX_notes_created_at ON dbo.notes (created_at DESC);
IF OBJECT_ID(N'dbo.note_photos', N'U') IS NULL
  CREATE TABLE dbo.note_photos (
    note_id      NVARCHAR(64)   NOT NULL CONSTRAINT PK_note_photos PRIMARY KEY
                 CONSTRAINT FK_note_photos_notes REFERENCES dbo.notes (id) ON DELETE CASCADE,
    content_type NVARCHAR(50)   NOT NULL,
    data         VARBINARY(MAX) NOT NULL,
    updated_at   BIGINT         NOT NULL
  );
IF OBJECT_ID(N'dbo.audit', N'U') IS NULL
  CREATE TABLE dbo.audit (
    id       BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_audit PRIMARY KEY,
    at       BIGINT         NOT NULL,
    action   NVARCHAR(20)   NOT NULL,
    note_id  NVARCHAR(64)   NULL,
    source   NVARCHAR(20)   NOT NULL,
    device   NVARCHAR(100)  NULL,
    ip       NVARCHAR(64)   NULL,
    summary  NVARCHAR(200)  NULL,
    details  NVARCHAR(400)  NULL
  );
-- Added later: what the phone recognised in the photo, and where it was taken.
IF COL_LENGTH(N'dbo.notes', N'description') IS NULL ALTER TABLE dbo.notes ADD description NVARCHAR(500) NULL;
IF COL_LENGTH(N'dbo.notes', N'latitude') IS NULL ALTER TABLE dbo.notes ADD latitude FLOAT NULL;
IF COL_LENGTH(N'dbo.notes', N'longitude') IS NULL ALTER TABLE dbo.notes ADD longitude FLOAT NULL;
-- Added later: a sentence about the photo from Azure AI Vision, written by the server.
IF COL_LENGTH(N'dbo.notes', N'caption') IS NULL ALTER TABLE dbo.notes ADD caption NVARCHAR(500) NULL;
-- Added later: text read from the photo, and the rest of what Azure AI Vision found (JSON).
-- vision is NULL until the photo has been analysed.
IF COL_LENGTH(N'dbo.notes', N'photo_text') IS NULL ALTER TABLE dbo.notes ADD photo_text NVARCHAR(MAX) NULL;
IF COL_LENGTH(N'dbo.notes', N'vision') IS NULL ALTER TABLE dbo.notes ADD vision NVARCHAR(MAX) NULL;
-- Added later: the category a note is filed under, like "Home". NULL means none.
IF COL_LENGTH(N'dbo.notes', N'category') IS NULL ALTER TABLE dbo.notes ADD category NVARCHAR(60) NULL;
-- Added later: a follow-up, with when it's due (ms) and whether it's done.
IF COL_LENGTH(N'dbo.notes', N'due_at') IS NULL ALTER TABLE dbo.notes ADD due_at BIGINT NULL;
IF COL_LENGTH(N'dbo.notes', N'done') IS NULL ALTER TABLE dbo.notes ADD done BIT NOT NULL CONSTRAINT DF_notes_done DEFAULT 0;
-- Added later: more photos and videos on a note (the first photo stays in note_photos;
-- videos themselves are in Azure Blob Storage), and notes deleted, so phones delete them too.
IF OBJECT_ID(N'dbo.note_media', N'U') IS NULL
  CREATE TABLE dbo.note_media (
    id           NVARCHAR(64)   NOT NULL CONSTRAINT PK_note_media PRIMARY KEY,
    note_id      NVARCHAR(64)   NOT NULL CONSTRAINT FK_note_media_notes REFERENCES dbo.notes (id) ON DELETE CASCADE,
    kind         NVARCHAR(10)   NOT NULL,
    content_type NVARCHAR(50)   NOT NULL,
    size         BIGINT         NOT NULL,
    data         VARBINARY(MAX) NULL,
    blob_name    NVARCHAR(200)  NULL,
    created_at   BIGINT         NOT NULL
  );
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_note_media_note')
  CREATE INDEX IX_note_media_note ON dbo.note_media (note_id);
IF OBJECT_ID(N'dbo.deleted_notes', N'U') IS NULL
  CREATE TABLE dbo.deleted_notes (
    id         NVARCHAR(64) NOT NULL CONSTRAINT PK_deleted_notes PRIMARY KEY,
    deleted_at BIGINT       NOT NULL
  );`;

const SELECT = `
  SELECT n.id, n.[text], n.category, n.description, n.caption, n.photo_text, n.vision, n.latitude, n.longitude, n.created_at, n.received_at,
    n.due_at, n.done, p.updated_at AS photo_version,
    (SELECT m.id, m.kind, m.content_type AS contentType, m.size, m.created_at AS createdAt
       FROM dbo.note_media m WHERE m.note_id = n.id ORDER BY m.created_at, m.id FOR JSON PATH) AS media_json
  FROM dbo.notes n LEFT JOIN dbo.note_photos p ON p.note_id = n.id`;

const toNote = (r) => r && ({
  id: r.id,
  text: r.text,
  category: r.category ?? null,
  dueAt: r.due_at == null ? null : Number(r.due_at),
  done: Boolean(r.done),
  media: parseJson(r.media_json) || [],
  description: r.description ?? null,
  caption: r.caption ?? null,
  photoText: r.photo_text ?? null,
  vision: parseJson(r.vision),
  latitude: r.latitude ?? null,
  longitude: r.longitude ?? null,
  // BIGINT columns come back as strings.
  createdAt: Number(r.created_at),
  receivedAt: Number(r.received_at),
  photoVersion: r.photo_version == null ? null : Number(r.photo_version),
});

function open(connectionString) {
  let ready = null;

  // Connects on first use and again after a failure. Azure SQL's free tier pauses
  // when idle, so the first request after a pause can take a while or fail once.
  function pool() {
    if (!ready) {
      const p = new sql.ConnectionPool(connectionString);
      p.on('error', () => { ready = null; });
      ready = p.connect()
        .then(async () => { await p.request().batch(SCHEMA); return p; })
        .catch((err) => { ready = null; p.close().catch(() => {}); throw err; });
    }
    return ready;
  }

  return {
    kind: 'Azure SQL',
    async check() {
      await (await pool()).request().query('SELECT 1 AS ok');
    },
    // description and location are left as they are when not given (undefined).
    async saveNote({ id, text, createdAt, photo, description, location, category, dueAt, done }) {
      const p = await pool();
      const r = p.request()
        .input('id', sql.NVarChar(64), id)
        .input('text', sql.NVarChar(sql.MAX), text)
        .input('createdAt', sql.BigInt, createdAt)
        .input('now', sql.BigInt, Date.now())
        .input('hasPhoto', sql.Bit, photo ? 1 : 0)
        .input('contentType', sql.NVarChar(50), photo ? photo.contentType : null)
        .input('data', sql.VarBinary(sql.MAX), photo ? photo.data : null)
        .input('setDescription', sql.Bit, description !== undefined ? 1 : 0)
        .input('setDue', sql.Bit, dueAt !== undefined ? 1 : 0)
        .input('dueAt', sql.BigInt, dueAt ?? null)
        .input('setDone', sql.Bit, done !== undefined ? 1 : 0)
        .input('done', sql.Bit, done ? 1 : 0)
        .input('setCategory', sql.Bit, category !== undefined ? 1 : 0)
        .input('category', sql.NVarChar(60), category ?? null)
        .input('description', sql.NVarChar(500), description ?? null)
        .input('setLocation', sql.Bit, location !== undefined ? 1 : 0)
        .input('latitude', sql.Float, location?.latitude ?? null)
        .input('longitude', sql.Float, location?.longitude ?? null);
      const result = await r.query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
          UPDATE dbo.notes WITH (UPDLOCK, SERIALIZABLE)
             SET [text] = @text, created_at = @createdAt, received_at = @now
           WHERE id = @id;
          IF @@ROWCOUNT = 0
            INSERT dbo.notes (id, [text], created_at, received_at) VALUES (@id, @text, @createdAt, @now);
          IF @hasPhoto = 1
          BEGIN
            UPDATE dbo.note_photos WITH (UPDLOCK, SERIALIZABLE)
               SET content_type = @contentType, data = @data, updated_at = @now
             WHERE note_id = @id;
            IF @@ROWCOUNT = 0
              INSERT dbo.note_photos (note_id, content_type, data, updated_at)
              VALUES (@id, @contentType, @data, @now);
            UPDATE dbo.notes SET caption = NULL, photo_text = NULL, vision = NULL WHERE id = @id; -- a new photo needs a new analysis
          END
          IF @setDescription = 1 UPDATE dbo.notes SET description = @description WHERE id = @id;
          IF @setCategory = 1 UPDATE dbo.notes SET category = @category WHERE id = @id;
          IF @setDue = 1 UPDATE dbo.notes SET due_at = @dueAt WHERE id = @id;
          IF @setDone = 1 UPDATE dbo.notes SET done = @done WHERE id = @id;
          DELETE FROM dbo.deleted_notes WHERE id = @id; -- sent again after a delete: it's back
          IF @setLocation = 1 UPDATE dbo.notes SET latitude = @latitude, longitude = @longitude WHERE id = @id;
        COMMIT;
        ${SELECT} WHERE n.id = @id;`);
      return toNote(result.recordset[0]);
    },
    async getNote(id) {
      const p = await pool();
      const result = await p.request().input('id', sql.NVarChar(64), id).query(`${SELECT} WHERE n.id = @id`);
      return toNote(result.recordset[0]) || null;
    },
    // category: undefined for every note, null for notes with no category, or a category's name.
    async listNotes(query, limit = 200, category) {
      const p = await pool();
      const text = (query || '').trim();
      const r = p.request().input('limit', sql.Int, limit);
      const where = [];
      if (text) {
        // [ is a wildcard in SQL Server's LIKE as well as % and _.
        r.input('pattern', sql.NVarChar(sql.MAX), `%${text.replace(/[\\%_[]/g, (c) => '\\' + c)}%`);
        where.push(`(n.[text] LIKE @pattern ESCAPE '\\' OR n.description LIKE @pattern ESCAPE '\\' OR n.caption LIKE @pattern ESCAPE '\\' OR n.photo_text LIKE @pattern ESCAPE '\\' OR n.category LIKE @pattern ESCAPE '\\')`);
      }
      if (category === null) where.push('n.category IS NULL');
      else if (category !== undefined) { r.input('category', sql.NVarChar(60), category); where.push('n.category = @category'); }
      const result = await r.query(
        `${SELECT.replace('SELECT', 'SELECT TOP (@limit)')} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY n.created_at DESC`
      );
      return result.recordset.map(toNote);
    },
    async listChanged(since, limit = 500) {
      const p = await pool();
      const result = await p.request()
        .input('since', sql.BigInt, since)
        .input('limit', sql.Int, limit)
        .query(`${SELECT.replace('SELECT', 'SELECT TOP (@limit)')} WHERE n.received_at >= @since ORDER BY n.received_at, n.id`);
      return result.recordset.map(toNote);
    },
    // Saves what Azure AI Vision found if the note still has the photo it was looked at in,
    // and marks the note as changed so phones fetch it. Returns the note, or null if the photo changed.
    async setVision(id, photoVersion, { caption, text, details }) {
      const p = await pool();
      const result = await p.request()
        .input('id', sql.NVarChar(64), id)
        .input('version', sql.BigInt, photoVersion)
        .input('caption', sql.NVarChar(500), caption ?? '')
        .input('photoText', sql.NVarChar(sql.MAX), text || null)
        .input('vision', sql.NVarChar(sql.MAX), JSON.stringify(details || {}))
        .input('now', sql.BigInt, Date.now())
        .query(`UPDATE n SET caption = @caption, photo_text = @photoText, vision = @vision, received_at = @now FROM dbo.notes n
                  JOIN dbo.note_photos p ON p.note_id = n.id AND p.updated_at = @version WHERE n.id = @id;
                SELECT @@ROWCOUNT AS changed;`);
      if (!result.recordset[0]?.changed) return null;
      return this.getNote(id);
    },
    // Photos not analysed yet, newest first.
    async listUnanalysed(limit = 20) {
      const p = await pool();
      const result = await p.request().input('limit', sql.Int, limit)
        .query(`SELECT TOP (@limit) n.id, p.updated_at AS photo_version FROM dbo.notes n
                JOIN dbo.note_photos p ON p.note_id = n.id WHERE n.vision IS NULL ORDER BY n.created_at DESC`);
      return result.recordset.map((r) => ({ id: r.id, photoVersion: Number(r.photo_version) }));
    },
    async listCategories() {
      const p = await pool();
      const result = await p.request().query(`SELECT category, COUNT(*) AS notes FROM dbo.notes
        WHERE category IS NOT NULL GROUP BY category ORDER BY category`);
      return result.recordset.map((r) => ({ name: r.category, notes: Number(r.notes) }));
    },
    // A photo or video added to a note. Marks the note as changed. Sent again (a retry), it's kept as it was.
    async addMedia({ id, noteId, kind, contentType, size, data = null, blobName = null, createdAt }) {
      const p = await pool();
      const result = await p.request()
        .input('id', sql.NVarChar(64), id)
        .input('noteId', sql.NVarChar(64), noteId)
        .input('kind', sql.NVarChar(10), kind)
        .input('contentType', sql.NVarChar(50), contentType)
        .input('size', sql.BigInt, size)
        .input('data', sql.VarBinary(sql.MAX), data)
        .input('blobName', sql.NVarChar(200), blobName)
        .input('createdAt', sql.BigInt, createdAt)
        .input('now', sql.BigInt, Date.now())
        .query(`IF NOT EXISTS (SELECT 1 FROM dbo.note_media WHERE id = @id)
                  INSERT dbo.note_media (id, note_id, kind, content_type, size, data, blob_name, created_at)
                  VALUES (@id, @noteId, @kind, @contentType, @size, @data, @blobName, @createdAt);
                UPDATE dbo.notes SET received_at = @now WHERE id = @noteId;
                ${SELECT} WHERE n.id = @noteId;`);
      return toNote(result.recordset[0]);
    },
    async getMedia(id) {
      const p = await pool();
      const result = await p.request().input('id', sql.NVarChar(64), id).query('SELECT * FROM dbo.note_media WHERE id = @id');
      const r = result.recordset[0];
      return r && { id: r.id, noteId: r.note_id, kind: r.kind, contentType: r.content_type, size: Number(r.size),
        data: r.data || null, blobName: r.blob_name, createdAt: Number(r.created_at) };
    },
    // Returns the removed item (for its stored video), or null if it wasn't there.
    async deleteMedia(noteId, id) {
      const r = await this.getMedia(id);
      if (!r || r.noteId !== noteId) return null;
      const p = await pool();
      await p.request()
        .input('id', sql.NVarChar(64), id)
        .input('noteId', sql.NVarChar(64), noteId)
        .input('now', sql.BigInt, Date.now())
        .query(`DELETE FROM dbo.note_media WHERE id = @id AND note_id = @noteId;
                UPDATE dbo.notes SET received_at = @now WHERE id = @noteId;`);
      return r;
    },
    // Deletes a note with its photos and videos, and remembers it so phones delete it too.
    // Returns the stored videos to remove, or null if there was no such note.
    async deleteNote(id) {
      const p = await pool();
      const result = await p.request()
        .input('id', sql.NVarChar(64), id)
        .input('now', sql.BigInt, Date.now())
        .query(`SET XACT_ABORT ON;
                SELECT blob_name FROM dbo.note_media WHERE note_id = @id AND blob_name IS NOT NULL;
                BEGIN TRANSACTION;
                  DELETE FROM dbo.notes WHERE id = @id;
                  DECLARE @gone INT = @@ROWCOUNT;
                  IF @gone > 0
                  BEGIN
                    UPDATE dbo.deleted_notes SET deleted_at = @now WHERE id = @id;
                    IF @@ROWCOUNT = 0 INSERT dbo.deleted_notes (id, deleted_at) VALUES (@id, @now);
                  END
                COMMIT;
                SELECT @gone AS gone;`);
      if (!result.recordsets[1]?.[0]?.gone) return null;
      return { blobs: result.recordsets[0].map((r) => r.blob_name) };
    },
    async listDeletions(since, limit = 500) {
      const p = await pool();
      const result = await p.request()
        .input('since', sql.BigInt, since)
        .input('limit', sql.Int, limit)
        .query('SELECT TOP (@limit) id, deleted_at FROM dbo.deleted_notes WHERE deleted_at >= @since ORDER BY deleted_at, id');
      return result.recordset.map((r) => ({ id: r.id, deletedAt: Number(r.deleted_at) }));
    },
    async getPhoto(id) {
      const p = await pool();
      const result = await p.request().input('id', sql.NVarChar(64), id)
        .query('SELECT content_type, data, updated_at FROM dbo.note_photos WHERE note_id = @id');
      const r = result.recordset[0];
      return r ? { contentType: r.content_type, data: r.data, version: Number(r.updated_at) } : null;
    },
    async addAudit(e) {
      const p = await pool();
      await p.request()
        .input('at', sql.BigInt, e.at)
        .input('action', sql.NVarChar(20), e.action)
        .input('noteId', sql.NVarChar(64), e.noteId ?? null)
        .input('source', sql.NVarChar(20), e.source)
        .input('device', sql.NVarChar(100), e.device ?? null)
        .input('ip', sql.NVarChar(64), e.ip ?? null)
        .input('summary', sql.NVarChar(200), e.summary ?? null)
        .input('details', sql.NVarChar(400), e.details ?? null)
        .query(`INSERT dbo.audit (at, action, note_id, source, device, ip, summary, details)
                VALUES (@at, @action, @noteId, @source, @device, @ip, @summary, @details)`);
    },
    // Newest first. before: only rows older than this id, for paging.
    async listAudit({ limit = 100, before = null, action = null, source = null } = {}) {
      const p = await pool();
      const r = p.request().input('limit', sql.Int, limit);
      const where = [];
      if (before != null) { where.push('id < @before'); r.input('before', sql.BigInt, before); }
      if (action?.length) {
        action.forEach((a, i) => r.input('action' + i, sql.NVarChar(20), a));
        where.push(`action IN (${action.map((_, i) => '@action' + i).join(', ')})`);
      }
      if (source) { where.push('source = @source'); r.input('source', sql.NVarChar(20), source); }
      const result = await r.query(`SELECT TOP (@limit) * FROM dbo.audit
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC`);
      return result.recordset.map((x) => ({
        id: Number(x.id),
        at: Number(x.at),
        action: x.action,
        noteId: x.note_id,
        source: x.source,
        device: x.device,
        ip: x.ip,
        summary: x.summary,
        details: x.details,
      }));
    },
    async reset() {
      await (await pool()).request().batch('DELETE FROM dbo.note_media; DELETE FROM dbo.note_photos; DELETE FROM dbo.notes; DELETE FROM dbo.audit; DELETE FROM dbo.deleted_notes;');
    },
    async close() {
      if (ready) (await ready.catch(() => null))?.close();
      ready = null;
    },
  };
}

function parseJson(text) {
  if (text == null) return null;
  try { return JSON.parse(text); } catch { return {}; }
}

module.exports = { open };
