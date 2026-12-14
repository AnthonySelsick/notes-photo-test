const path = require('node:path');
const os = require('node:os');
const { createApp } = require('./app');

const port = Number(process.env.PORT) || 3000;
const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
const app = createApp({ dataDir });

app.listen(port, '0.0.0.0', () => {
  console.log(`Notes server running. Data is kept in ${dataDir}`);
  console.log(`Open the website on this computer:  http://localhost:${port}`);
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
  for (const ip of addresses) {
    console.log(`Server address to type into the phone app:  http://${ip}:${port}`);
  }
});
