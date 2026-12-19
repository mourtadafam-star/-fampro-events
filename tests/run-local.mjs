// Lance les suites statiques et métier sans identifiants ni réseau.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const commands = [
  ['tests/lint.mjs'],
  ['tests/design-modernisation.mjs'],
  ['tests/production-readiness.mjs'],
  ['--test', 'tests/inventory.test.mjs', 'tests/quotes.test.mjs', 'tests/finance.test.mjs', 'tests/finance-report.test.mjs', 'tests/expenses.test.mjs', 'tests/finance-consolidated.test.mjs'],
];
for (const args of commands) {
  console.log('\n> node ' + args.join(' '));
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error('Échec : ' + args.join(' '));
    process.exit(result.status ?? 1);
  }
}
console.log('\nToutes les suites locales ont réussi.');
