// Starts the wallet API.
//   --test-mode   honour the x-test-outcome header (also TEST_MODE=1)
//   --reset       start from an empty database
// WALLET_DB chooses the database file (default .data/wallet.db), PORT the port (default 3000).
import { openDatabase } from './database.mjs';
import { createApp } from './server.mjs';

const args = process.argv.slice(2);
const port = Number(process.env.PORT ?? 3000);
const testMode = args.includes('--test-mode') || process.env.TEST_MODE === '1';
const file = process.env.WALLET_DB ?? '.data/wallet.db';

const db = openDatabase(file, { reset: args.includes('--reset') });

createApp({ db, testMode }).listen(port, () => {
  console.log(`Player wallet API at http://localhost:${port} (database: ${file}${testMode ? ', test mode' : ''})`);
  console.log(`Try it in the browser: http://localhost:${port}/docs`);
});
