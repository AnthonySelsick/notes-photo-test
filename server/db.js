// Picks the database. With AZURE_SQL_CONNECTION_STRING set (as on Azure), notes and
// photos go to Azure SQL. Without it, they go to a local SQLite file, for running
// the server on your own computer.
function openDb({ sqlConnectionString, dataDir }) {
  if (sqlConnectionString) return require('./db-sqlserver').open(sqlConnectionString);
  return require('./db-sqlite').open(dataDir);
}

module.exports = { openDb };
