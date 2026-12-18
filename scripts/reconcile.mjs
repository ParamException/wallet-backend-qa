// Reconciliation report: runs every check in sql/checks/ against a wallet database.
//
//   npm run reconcile                                   checks .data/wallet.db
//   npm run reconcile -- --db .data/wallet-test.db      checks another database
//   npm run reconcile -- --markdown                     prints a Markdown table (used for the CI summary)
//
// Exits with code 1 if any check finds an exception, so it can gate a pipeline.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { runChecks, tableCounts } from './checks.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const file = option('--db') ?? process.env.WALLET_DB ?? '.data/wallet.db';
const markdown = args.includes('--markdown');
const SHOW = 5; // exceptions listed per check

if (!existsSync(file)) {
  console.error(`No database at ${file}. Start the app once (npm start) or pass --db <file>.`);
  process.exit(2);
}

const db = new DatabaseSync(file, { readOnly: true });
const results = runChecks(db);
const counts = tableCounts(db);
const failed = results.filter((r) => r.exceptions.length > 0);
const scope = `${counts.players} players, ${counts.transactions} transactions, ${counts.rounds} rounds, ${counts.bonuses} bonuses`;

if (markdown) {
  console.log(`### Reconciliation report\n\nChecked ${scope} in \`${file}\`.\n`);
  console.log('| Check | Rule | Exceptions |\n|---|---|---|');
  for (const { check, exceptions } of results) {
    console.log(`| ${exceptions.length ? '❌' : '✅'} ${check.id} | ${check.title} | ${exceptions.length} |`);
  }
  for (const { check, exceptions } of failed) {
    console.log(`\n**${check.id}**\n`);
    for (const e of exceptions.slice(0, SHOW)) console.log(`- player \`${e.player_id}\`, \`${e.ref}\`: ${e.problem}`);
  }
} else {
  console.log(`Reconciliation report for ${file}`);
  console.log(`Checked ${scope}.\n`);
  for (const { check, exceptions } of results) {
    const mark = exceptions.length ? '✗' : '✓';
    console.log(`${mark} ${check.id}  ${check.title}  (${exceptions.length} exception${exceptions.length === 1 ? '' : 's'})`);
    for (const e of exceptions.slice(0, SHOW)) console.log(`      player ${e.player_id}  ${e.ref}\n        ${e.problem}`);
    if (exceptions.length > SHOW) console.log(`      ...and ${exceptions.length - SHOW} more`);
  }
  console.log(failed.length ? `\n${failed.length} check(s) found exceptions.` : '\nEverything reconciles.');
}

process.exit(failed.length ? 1 : 0);
