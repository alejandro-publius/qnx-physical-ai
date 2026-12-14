// Portable regression for any receiver with Hub's line-oriented I/O contract.
// One program invocation per run. Compile your own adapter separately.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

export const messages = [[2,2,12], [1,3,9], [2,3,13]];
export const expected = [12,12,13];
export const input = '3\n' + messages.map(row => row.join(' ') + '\n').join('');

export function verdict(text) {
  const rows = text.replaceAll('\r\n','\n').split('\n');
  if (rows.pop() !== '' || rows.length !== expected.length || rows.some(x => !/^(0|[1-9][0-9]?)$/.test(x)))
    throw Error('Expected three replies, one decimal number per line.');
  const values = rows.map(Number);
  const failed = values.findIndex((n,i)=>n !== expected[i]);
  return failed < 0 ? {passed:true, replies:values} :
    {passed:false, replies:values, message:failed+4, expected:expected[failed], observed:values[failed]};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw Error('Use --input or --verify.');
    if (process.argv[2] === '--input') process.stdout.write(input);
    else if (process.argv[2] === '--verify') {
      const result = verdict(readFileSync(0, 'utf8'));
      console.log(JSON.stringify(result));
      if (!result.passed) process.exitCode = 1;
    } else throw Error('Use --input or --verify.');
  } catch (e) { console.error(e.message); process.exitCode = 2; }
}
