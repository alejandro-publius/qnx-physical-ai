import { readFileSync, constants, openSync, closeSync, fstatSync } from 'node:fs';

export function readSmall(path, max = 128 * 1024) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) throw new Error('Expected a regular file up to ' + max + ' bytes.');
    return readFileSync(fd, 'utf8');
  } finally { closeSync(fd); }
}
