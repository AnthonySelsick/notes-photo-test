const path = require('node:path');
const os = require('node:os');
const { createApp } = require('./app');
const { sqlSettings } = require('./sql-config');

const port = Number(process.env.PORT) || 3000;
let sqlConnectionString;
try {
  sqlConnectionString = sqlSettings();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const accessKey = process.env.ACCESS_KEY || '';
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
const onAzure = Boolean(process.env.WEBSITE_SITE_NAME);

if (onAzure && !accessKey) {
  console.error('ACCESS_KEY is not set. Add it under Environment variables in the Azure portal; the server will not start without it on Azure.');
  process.exit(1);
}

const app = createApp({ dataDir, sqlConnectionString, accessKey });

app.listen(port, () => {
  console.log(sqlConnectionString ? 'Notes server running on Azure SQL.' : `Notes server running. Data is kept in ${dataDir}`);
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
