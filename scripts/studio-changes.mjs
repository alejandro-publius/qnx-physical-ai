import { isDeepStrictEqual } from 'node:util';
import { reproduceChanges, savedChanges } from '../lib/studio-changes.mjs';

const usage = 'node scripts/studio-changes.mjs SAMPLES [--json]';
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(usage);
  else {
    if (!args[0] || args.length > 2 || (args[1] && args[1] !== '--json')) throw Error(usage);
    const actual = await reproduceChanges(args[0]);
    if (args[1]) console.log(JSON.stringify(actual, null, 2));
    else {
      if (!isDeepStrictEqual(actual, savedChanges()))
        throw Error('One or more recordings differ from the saved changes.');
      console.log('Rebuilt original and patched C · host only · virtual I/O');
      for (const row of Object.values(actual.devices))
        console.log(
          `${row.title} — ${row.metric} · ${row.before} → ${row.after} of ${row.cases} · ${row.controls} controls`,
        );
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
