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
  );`;

const SELECT = `
  SELECT n.id, n.[text], n.created_at, n.received_at, p.updated_at AS photo_version
  FROM dbo.notes n LEFT JOIN dbo.note_photos p ON p.note_id = n.id`;

const toNote = (r) => r && ({
  id: r.id,
  text: r.text,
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
    async saveNote({ id, text, createdAt, photo }) {
      const p = await pool();
      const r = p.request()
        .input('id', sql.NVarChar(64), id)
        .input('text', sql.NVarChar(sql.MAX), text)
        .input('createdAt', sql.BigInt, createdAt)
        .input('now', sql.BigInt, Date.now())
        .input('hasPhoto', sql.Bit, photo ? 1 : 0)
        .input('contentType', sql.NVarChar(50), photo ? photo.contentType : null)
        .input('data', sql.VarBinary(sql.MAX), photo ? photo.data : null);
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
          END
        COMMIT;
        ${SELECT} WHERE n.id = @id;`);
      return toNote(result.recordset[0]);
    },
    async getNote(id) {
      const p = await pool();
      const result = await p.request().input('id', sql.NVarChar(64), id).query(`${SELECT} WHERE n.id = @id`);
      return toNote(result.recordset[0]) || null;
    },
    async listNotes(query, limit = 200) {
      const p = await pool();
      const text = (query || '').trim();
      const r = p.request().input('limit', sql.Int, limit);
      if (!text) {
        return (await r.query(`${SELECT.replace('SELECT', 'SELECT TOP (@limit)')} ORDER BY n.created_at DESC`))
          .recordset.map(toNote);
      }
      // [ is a wildcard in SQL Server's LIKE as well as % and _.
      r.input('pattern', sql.NVarChar(sql.MAX), `%${text.replace(/[\\%_[]/g, (c) => '\\' + c)}%`);
      const result = await r.query(
        `${SELECT.replace('SELECT', 'SELECT TOP (@limit)')} WHERE n.[text] LIKE @pattern ESCAPE '\\' ORDER BY n.created_at DESC`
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
    async getPhoto(id) {
      const p = await pool();
      const result = await p.request().input('id', sql.NVarChar(64), id)
        .query('SELECT content_type, data, updated_at FROM dbo.note_photos WHERE note_id = @id');
      const r = result.recordset[0];
      return r ? { contentType: r.content_type, data: r.data, version: Number(r.updated_at) } : null;
    },
    async reset() {
      await (await pool()).request().batch('DELETE FROM dbo.note_photos; DELETE FROM dbo.notes;');
    },
    async close() {
      if (ready) (await ready.catch(() => null))?.close();
      ready = null;
    },
  };
}

module.exports = { open };
