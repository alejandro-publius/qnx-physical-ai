// The same exit contract applies to all clients, including later additions.
// Always retain the raw observation and classify missing signals as failures.
export function verdict({ close, cleanup, exit }) {
  if (!['clean', 'failed'].includes(close) || !Number.isInteger(cleanup) ||
      !Number.isInteger(exit) || exit < 0 || exit > 255) throw new Error('Invalid observation');
  if (close === 'clean') return cleanup === 0 && exit === 0 ? 'clean' : 'regression';
  if (cleanup !== -4) return 'library';
  return exit === 0 ? 'caller' : 'reported';
}

// For reviewed C sources only. A bare call immediately before success in
// main can check the return value. Wrappers and other shapes need review.
export function editCaller(source) {
  return source.replace(
    /^([ \t]*)smbus_cleanup\(([A-Za-z_]\w*)\);[ \t]*(?=\n\s*return\s+(?:0|EXIT_SUCCESS);)/gm,
    '$1if (smbus_cleanup($2)) return 1;',
  );
}
