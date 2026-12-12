// Explicitly chosen local project. No token, remote write permission, or server-side path.
export async function installHere(files) {
  const root = await window.showDirectoryPicker({ mode: 'readwrite' });
  const paths = Object.keys(files);
  // The native CLI offers exclusive file creation. The web API has no O_EXCL.
  // Preflight every path first and recheck every file directly before writing.
  async function vacant(dir, leaf) {
    try {
      await dir.getFileHandle(leaf);
    } catch (e) {
      if (e.name === 'NotFoundError') return;
      throw e;
    }
    throw new Error('Already installed or file exists. Choose a clean project. No overwrites allowed.');
  }
  const plan = [];
  for (const path of paths) {
    const parts = path.split('/'),
      leaf = parts.pop();
    if (
      !/^\.(github|qnxhub|genome-lab)\//.test(path) ||
      path.split('/').some((p) => !p || p === '..' || p === '.')
    )
      throw new Error('Unexpected bundle path.');
    let dir = root;
    for (const part of parts) {
      try {
        dir = await dir.getDirectoryHandle(part);
      } catch (e) {
        if (e.name === 'NotFoundError') {
          dir = null;
          break;
        }
        throw e;
      }
    }
    if (dir) await vacant(dir, leaf);
    plan.push({ parts, leaf, path });
  }
  const done = [];
  try {
    // Enable the workflow only after its supporting files are written.
    plan.sort((a, b) => Number(a.path.startsWith('.github/')) - Number(b.path.startsWith('.github/')));
    for (const { path, parts, leaf } of plan) {
      let dir = root;
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
      await vacant(dir, leaf);
      const h = await dir.getFileHandle(leaf, { create: true });
      done.push(path);
      const writer = await h.createWritable();
      try {
        await writer.write(files[path]);
        await writer.close();
      } catch (e) {
        await writer.abort().catch(() => {});
        throw e;
      }
      if ((await (await h.getFile()).text()) !== files[path])
        throw new Error('File changed during install.');
    }
  } catch (e) {
    throw new Error(
      e.message +
        (done.length ? ' Inspect these paths for a partial install — ' + done.join(', ') : ''),
    );
  }
  return { name: root.name, count: done.length };
}
