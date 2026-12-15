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

test('a string from the portal Connection strings section is used', () => {
  assert.strictEqual(sqlSettings({ SQLAZURECONNSTR_DefaultConnection: 'Server=a' }), 'Server=a');
  assert.strictEqual(sqlSettings({ SQLCONNSTR_Other: 'Server=b' }), 'Server=b');
  assert.strictEqual(sqlSettings({ SQLAZURECONNSTR_Zeta: 'Server=z', SQLAZURECONNSTR_DefaultConnection: 'Server=d' }), 'Server=d');
  assert.strictEqual(sqlSettings({ AZURE_SQL_CONNECTION_STRING: 'Server=c', SQLAZURECONNSTR_DefaultConnection: 'Server=d' }), 'Server=c');
});

test('a leftover password placeholder is caught', () => {
  assert.throws(() => sqlSettings({ SQLAZURECONNSTR_DefaultConnection: 'Server=a;Password={your_password};' }), /your_password/);
});
