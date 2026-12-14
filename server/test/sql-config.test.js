const { test } = require('node:test');
const assert = require('node:assert');
const { sqlSettings } = require('../sql-config');

test('no settings means SQLite', () => {
  assert.strictEqual(sqlSettings({}), '');
});

test('the connection string wins', () => {
  assert.strictEqual(sqlSettings({ AZURE_SQL_CONNECTION_STRING: ' Server=x ', AZURE_SQL_SERVER: 'y' }), 'Server=x');
});

test('four short settings make a config', () => {
  const c = sqlSettings({ AZURE_SQL_SERVER: 'tcp:ant-sql,1433', AZURE_SQL_DATABASE: 'notes', AZURE_SQL_USER: 'ant', AZURE_SQL_PASSWORD: 'a;b' });
  assert.strictEqual(c.server, 'ant-sql.database.windows.net');
  assert.strictEqual(c.database, 'notes');
  assert.strictEqual(c.password, 'a;b');
  assert.strictEqual(c.options.encrypt, true);
  assert.strictEqual(sqlSettings({ AZURE_SQL_SERVER: 'ant-sql.database.windows.net', AZURE_SQL_DATABASE: 'n', AZURE_SQL_USER: 'u', AZURE_SQL_PASSWORD: 'p' }).server, 'ant-sql.database.windows.net');
});

test('a missing short setting is named', () => {
  assert.throws(() => sqlSettings({ AZURE_SQL_SERVER: 's', AZURE_SQL_USER: 'u' }), /AZURE_SQL_DATABASE, AZURE_SQL_PASSWORD are missing/);
});
