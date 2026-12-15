// Works out how to reach Azure SQL from the app settings. Either one setting:
//   AZURE_SQL_CONNECTION_STRING  the ADO.NET string from the portal, password filled in
// or four short ones, easier to type on a phone:
//   AZURE_SQL_SERVER    the server name, e.g. ant-notes-sql (or ant-notes-sql.database.windows.net)
//   AZURE_SQL_DATABASE  the database name
//   AZURE_SQL_USER      the server admin login
//   AZURE_SQL_PASSWORD  that login's password
// A string added in the portal under Connection strings (any name, type SQLAzure or
// SQLServer) also works: Azure passes it on as SQLAZURECONNSTR_<name> or SQLCONNSTR_<name>.
// Returns a connection string, a config object for mssql, or '' for none (SQLite is used).
function sqlSettings(env = process.env) {
  const str = (env.AZURE_SQL_CONNECTION_STRING || portalConnectionString(env)).trim();
  if (str) {
    if (/\{your_password\}/i.test(str)) {
      throw new Error('The database connection string still says {your_password}. Replace it, curly brackets included, with the SQL admin password.');
    }
    return str;
  }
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

function portalConnectionString(env) {
  const names = Object.keys(env).filter((k) => /^(SQLAZURECONNSTR|SQLCONNSTR)_/.test(k) && env[k]).sort();
  const preferred = names.find((k) => k.endsWith('_DefaultConnection')) || names[0];
  return preferred ? env[preferred] : '';
}

module.exports = { sqlSettings };
