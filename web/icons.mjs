const shapes = {
  genome: 'M5 3c0 10 14 8 14 18M19 3c0 10-14 8-14 18M6 5h12M6 19h12M8 8h8M8 16h8',
  back: 'M4 5v6h6M4 11a8 8 0 1 1 1 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M3 4q6-2 9 1 3-3 9-1v15q-6-2-9 1-3-3-9-1zM12 5v15',
  plus: 'M12 5v14M5 12h14',
  x: 'M5 5l14 14M5 19 19 5',
  down: 'm6 9 6 6 6-6',
  left: 'm14 6-6 6 6 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  up: 'm6 15 6-6 6 6',
  repo: 'M5 5a2 2 0 0 1 2-2h12v17H7a2 2 0 0 1 0-4h12M5 5v13M9 7h6',
  save: 'M6 3h12v18l-6-4-6 4z',
  copy: 'M8 8h12v13H8zM15 5V3H3v12h2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  filter: 'M3 7h5m4 0h9M3 17h11m4 0h3M8 4v6M16 14v6',
  history: 'M3 10a9 9 0 1 1 1.2 7M3 4v6h6M12 7v5l4 2',
  play: 'M7 4v16l13-8z',
  check: 'm4 12 5 5 11-11',
  match: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M2 12h20',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 13h6M9 17h4',
  fileup: 'M4 15v5h16v-5M12 16V3M7 8l5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v13M7 11l5 5 5-5',
  branch: 'M6 3v12m0 0a3 3 0 1 0 .01 0M18 9a3 3 0 1 0-.01 0M18 9q0 9-9 9',
  stack: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  mutex: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  ipc: 'M3 8h17l-5-5M21 16H4l5 5',
  pipe: 'M4 3h6v10h10v7H8a4 4 0 0 1-4-4zM2 3h10M20 11v11',
  shm: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1M16 7h2M16 17h2',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  activity: 'M3 20h18M5 16V9m5 7V5m5 11v-4m5 4V3',
  builder: 'M3 3h7v6H3zM14 15h7v6h-7zM7 9v6q0 3 3 3h4m3-14v6m-3-3h6',
  terminal: 'm4 6 6 6-6 6M13 18h7',
  star: 'm12 2 3.1 6.5L22 9.6l-5 5 .95 7.1-5.95-3.4-6 3.4 1-7.1-5-5 6.9-1.1z',
  folder: 'M3 5h7l2 3h9v12H3z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.3',
  external: 'M9 5H4v15h15v-5M13 4h7v7M20 4 10 14',
};
export function icon(name, size = 18, fill = false) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (shapes[name] || shapes.stack) +
    '"/></svg>'
  );
}
