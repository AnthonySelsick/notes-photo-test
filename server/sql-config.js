// Works out how to reach Azure SQL from the app settings. Either one setting:
//   AZURE_SQL_CONNECTION_STRING  the ADO.NET string from the portal, password filled in
// or four short ones, easier to type on a phone:
//   AZURE_SQL_SERVER    the server name, e.g. ant-notes-sql (or ant-notes-sql.database.windows.net)
//   AZURE_SQL_DATABASE  the database name
//   AZURE_SQL_USER      the server admin login
//   AZURE_SQL_PASSWORD  that login's password
// Returns a connection string, a config object for mssql, or '' for none (SQLite is used).
function sqlSettings(env = process.env) {
  const str = (env.AZURE_SQL_CONNECTION_STRING || '').trim();
  if (str) return str;
  const server = (env.AZURE_SQL_SERVER || '').trim()
    .replace(/^tcp:/i, '')
    .replace(/,\d+$/, '');
  if (!server) return '';
  const missing = ['AZURE_SQL_DATABASE', 'AZURE_SQL_USER', 'AZURE_SQL_PASSWORD'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`AZURE_SQL_SERVER is set but ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing.`);
  return {
    server: server.includes('.') ? server : `${server}.database.windows.net`,
    port: 1433,
    database: env.AZURE_SQL_DATABASE.trim(),
    user: env.AZURE_SQL_USER.trim(),
    password: env.AZURE_SQL_PASSWORD,
    connectionTimeout: 30000,
    options: { encrypt: true, trustServerCertificate: false },
  };
}

module.exports = { sqlSettings };
