// Some browsers deny access to localStorage on file: URLs. Keep the
// current page usable without replacing any previously stored releases.
const transient = new Map();
const memory = {
  temporary: true,
  getItem: (key) => transient.get(key) ?? null,
  setItem: (key, value) => transient.set(key, value),
};
let selected;
export function caseStorage() {
  if (selected) return selected;
  try {
    const storage = globalThis.localStorage;
    storage.getItem('qnx-hub.casebook.v1');
    selected = storage;
  } catch {
    selected = memory;
  }
  return selected;
}
