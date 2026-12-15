// Shared by the portable kit, the local CLI and the browser. These are the
// results we expect, written independently of the C probes and host logs.
export const cases = Object.freeze({
  sqlite: [
    'case=baseline status=SQLITE_CONSTRAINT_NOTNULL events=1 readings=0 orphans=1 complete=0',
    'case=rollback status=SQLITE_CONSTRAINT_NOTNULL events=0 readings=0 orphans=0 complete=0',
    'case=retry status=SQLITE_OK events=1 readings=1 orphans=0 complete=1',
    'case=redelivery status=SQLITE_CONSTRAINT_PRIMARYKEY events=1 readings=1 orphans=0 complete=1',
  ],
  zlib: [
    'case=truncated status=Z_BUF_ERROR before_bytes=12 after_bytes=0',
    'case=valid status=Z_STREAM_END before_bytes=18 after_bytes=18',
    'case=corrupt_tail status=Z_DATA_ERROR before_bytes=12 after_bytes=0',
  ],
  curl: [
    'case=relative status=CURLUE_OK before_path=/board.bin after_path=/firmware/v2/board.bin',
    'case=root status=CURLUE_OK before_path=/board.bin after_path=/board.bin',
    'case=parent status=CURLUE_OK before_path=/stable/board.bin after_path=/firmware/stable/board.bin',
  ],
  libpng: [
    'case=truncated status=rejected before_pixels=6 after_pixels=0',
    'case=valid status=accepted before_pixels=6 after_pixels=6',
  ],
});

export const reportLimit = 4096;

export function checkReport(id, digest, text, required = 'any') {
  if ((!Object.hasOwn(cases, id) && id !== 'control') || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Unknown test revision.');
  if (typeof text !== 'string' || text.length > reportLimit || /[^\x20-\x7e\r\n]/.test(text))
    throw Error('Choose a plain text result from the test kit, up to 4 KiB.');
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const header = /^hub_port=1 source=([a-f0-9]{64}) system=(Darwin|Linux|QNX) release=([A-Za-z0-9._+-]{1,128}) machine=([A-Za-z0-9._+-]{1,128}) arch=(x86_64|aarch64|other)$/.exec(lines[0]);
  if (!header) throw Error('Missing or invalid test header. Save the complete output of the kit.');
  const [, source, system, release, machine, arch] = header;
  if (digest !== source) throw Error('The source differs. Rebuild with the test kit for this revision.');
  if (system === 'QNX' && (!/^8\.0(?:\.\d+)*$/.test(release) || arch === 'other'))
    throw Error('Expected QNX 8.0 on x86_64 or AArch64.');
  if ((/^(arm64|aarch64)$/i.test(machine) && arch !== 'aarch64') ||
      (/^(x86pc|x86_64|amd64)$/i.test(machine) && arch !== 'x86_64'))
    throw Error('The reported machine and binary architectures disagree.');
  const target = system === 'QNX' ? 'qnx-' + arch : 'host';
  if (required !== 'any' && required !== target)
    throw Error('This result is for ' + target + '. Expected ' + required + '.');
  const library = /^library=([a-z]+) version=([0-9]+\.[0-9][0-9A-Za-z._+-]{0,60})$/.exec(lines[1]);
  if (!library || library[1] !== id || library[2].length > 64) throw Error('The library or version is missing or incorrect.');
  if (id === 'control' && library[2] !== '1.0') throw Error('Unexpected control version.');
  const expected = id === 'control' ? ['case=publish status=ok delivered=1 duplicate=0'] : cases[id];
  if (lines.length !== expected.length + 4 || lines.at(-2) !== 'hub_end=ok' || lines.at(-1) !== '')
    throw Error('The test did not finish cleanly. Check for missing or extra lines.');
  const rows = expected.map((line, index) => {
    const row = Object.fromEntries(line.split(' ').map(part => part.split('=')));
    if (lines[index + 2] !== line) throw Error('Unexpected result for ' + row.case + '. Expected ' + line);
    return row;
  });
  return { id, source, system, release, machine, arch, target, version: library[2], rows };
}
