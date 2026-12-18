// Runs the Postman collection headless with Newman, against a fresh copy of the API,
// then runs the reconciliation checks on the database the collection wrote to.
//
//   npm run test:postman
//
// Exits with code 1 if any Postman test or any reconciliation check fails.
import newman from 'newman';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../app/database.mjs';
import { createApp } from '../app/server.mjs';
import { runChecks } from './checks.mjs';

const DB_FILE = '.data/postman.db';
const collection = new URL('../postman/player-wallet.postman_collection.json', import.meta.url);
const environment = new URL('../postman/local.postman_environment.json', import.meta.url);

const db = openDatabase(DB_FILE, { reset: true });
const server = createApp({ db, testMode: true }).listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const baseUrl = `http://localhost:${server.address().port}`;

const summary = await new Promise((resolve, reject) =>
  newman.run(
    {
      collection: fileURLToPath(collection),
      environment: fileURLToPath(environment),
      envVar: [{ key: 'baseUrl', value: baseUrl }],
      reporters: ['cli'],
    },
    (error, result) => (error ? reject(error) : resolve(result)),
  ),
);
server.close();

const reconciliation = runChecks(new DatabaseSync(DB_FILE, { readOnly: true }));
const broken = reconciliation.filter((r) => r.exceptions.length > 0);
console.log('\nReconciliation of the data the collection wrote:');
for (const { check, exceptions } of reconciliation) {
  console.log(`  ${exceptions.length ? '✗' : '✓'} ${check.id}  ${check.title}`);
}

const failures = summary.run.failures.length;
process.exit(failures > 0 || broken.length > 0 ? 1 : 0);
