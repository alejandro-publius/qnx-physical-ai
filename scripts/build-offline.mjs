// Rebuild the inner documents first. The tour embeds both the reviewer
// and the challenge, which contain their own copy of the same export kit.
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const require = createRequire(import.meta.url);
for (const name of ['jsdom','esbuild','buffer/','sha.js/sha256','crc-32']) {
  try { require.resolve(name); }
  catch { throw Error('Missing '+name+'. Install the offline build dependencies in tools/tour/README.md and set NODE_PATH.'); }
}
function run(...args) {
  execFileSync(process.execPath,args,{cwd:root,stdio:'inherit'});
}
run('trace/examples/fifo/src/build.mjs');
run('trace/scripts/build.mjs');
run('tools/review-challenge/build.mjs');
run('scripts/build-review.mjs');
run('tools/portable/build.cjs');
run('tools/tour/build.cjs','tools/portable/QNX-Hub-Offline.html','QNX-Hub-Guided-Tour.html');
