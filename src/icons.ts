const paths: Record<string, string> = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  check: 'M4 12l5 5L20 6',
  panel: 'M5 3.5h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2v-13q0-2 2-2ZM9 4v16',
  columns: 'M4.5 4h4q1 0 1 1v14q0 1-1 1h-4q-1 0-1-1V5q0-1 1-1ZM15.5 4h4q1 0 1 1v14q0 1-1 1h-4q-1 0-1-1V5q0-1 1-1Z',
  split: 'M5 3.5h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2v-13q0-2 2-2ZM15 4v16',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3q4 4 4 9t-4 9q-4-4-4-9t4-9',
  reload: 'M20 12a8 8 0 1 1-2.4-5.7L20 8.6M20 3.5v5.1h-5.1',
  camera: 'M8.5 6 10 3.5h4L15.5 6H19q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V8q0-2 2-2ZM15.5 12.7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  eye: 'M2 12q4-7 10-7t10 7q-4 7-10 7T2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  outside: 'M14 4h6v6M20 4l-9 9M18 14v4q0 2-2 2H6q-2 0-2-2V8q0-2 2-2h4',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
  edit: 'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M19 2.5l2.5 2.6L11 15.6l-3.6.9 1-3.6Z',
  chat: 'M21 11.6c0 4.8-4.1 8.5-9 8.5-1.5 0-2.8-.2-4.2-.8L3 21l1.4-4.9A8 8 0 0 1 3 11.6C3 6.8 7 3 12 3s9 3.8 9 8.6Z',
  folder:
    'M2 7V5a1.5 1.5 0 0 1 1.5-1.5H9L12 7h8.5A1.5 1.5 0 0 1 22 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5Z',
  gear: 'M9.6 2h4.8l.55 2.45 2.2 1.3 2.45-.75 2.3 4-1.75 1.8v2.4L21.9 15l-2.3 4-2.45-.75-2.2 1.3L14.4 22H9.6l-.55-2.45-2.2-1.3L4.4 19l-2.3-4 1.75-1.8v-2.4L2.1 9l2.3-4 2.45.75 2.2-1.3ZM15.4 12a3.4 3.4 0 1 0-6.8 0 3.4 3.4 0 0 0 6.8 0',
  terminal: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM6 9l3 3-3 3m6 0h5',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  bug: 'M8 8a4 4 0 1 1 8 0m-6-4L8 2m6 2 2-2M6 10Q6 8 8 8h8q2 0 2 2v5a6 6 0 0 1-12 0ZM6 12Q3 12 2.5 9M6 15H2m5 3q-3 0-4 3m15-9q3 0 3.5-3M18 15h4m-5 3q3 0 4 3m-10-7v6',
  file: 'M14 2H6a2 2 0 0 0-2 2v16q0 2 2 2h12q2 0 2-2V8ZM14 2v6h6M8 12h8M8 16h6',
  idea: 'M9 17c0-3-4-3.5-4-8a7 7 0 0 1 14 0c0 4.5-4 5-4 8ZM10 21h4',
  shield: 'M12 2 3.5 5.5V11q0 7 8.5 11 8.5-4 8.5-11V5.5ZM8.7 11.8l2.2 2.2 4.5-4.5',
  send: 'M21.3 3.9 14.8 21 11 13l-8-3.8L20.2 2.7q1.6-.5 1.1 1.2ZM11 13 21 3',
  branch: 'M6 3v12m3 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM21 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-3 3q0 9-9 9',
  dots: 'M4 12h.1M12 12h.1M20 12h.1',
  clock: 'M3 11a9 9 0 1 1 1.5 6M3 5v6h5m4-4v5l3 2',
  sliders:
    'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  palette:
    'M22 12a10 10 0 1 0-10 10c3 0 3-2 2-3q-2-4 2-4h3q3 0 3-3ZM7 13h.8v.8H7ZM8 8h.8v.8H8Zm5-2h.8v.8H13Zm4 3h.8v.8H17Z',
  layers: 'M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  bell: 'M7 18H3q2-2 2-8a7 7 0 0 1 14 0q0 6 2 8ZM10 21q2 2 4 0',
  blocks: 'M3 4h6q1 0 1 1v5H3ZM14 14h7v7h-7ZM3 14h7v7H3Zm10-8 5-4 4 5-5 4Z',
  plug: 'M14 7l4-4M18 11l4-4M10 5l9 9m-2-2-5 5a4 4 0 0 1-6-6l5-5m-5 11-4 4',
  slash: 'M15 4 9 20M3 7v10m18-10v10',
  chart: 'M4 19v-6m7 6V4m8 15V9',
  data: 'M3 6a9 3.5 0 1 1 18 0A9 3.5 0 0 1 3 6ZM3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  keys: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M6 12h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M9 15h6',
  star: 'M12 2l3 6.4L22 9.5l-5 5 1.2 7-6.2-3.3-6.2 3.3L7 14.5l-5-5 7-1.1Z',
  copy: 'M9 8h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V10q0-2 2-2ZM3 16V4q0-2 2-2h10',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  monitor: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 17v4m-4 0h8',
  pin: 'M9 3h10l-2 1v6l3 4H6l3-4V4ZM13 14v7',
  image:
    'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-5 5 6M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',
  sun: 'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0ZM3 12H1m20 0h2M12 1v2m0 18v2M4 4l1.6 1.6m12.8 12.8L20 20M4 20l1.6-1.6M18.4 5.6 20 4',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  paper: 'M21 11 12 20A6 6 0 1 1 3.5 11.5l8.6-8.6a4 4 0 1 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8-8',
  stop: 'M6 6h12v12H6Z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6ZM12 6v14',
}
function mascot() {
  return `<svg class="pet" viewBox="0 0 44 29" shape-rendering="crispEdges" aria-hidden="true">
<g class="spark"><path fill="#ffe4a0" d="M4 10h1V8h1v2h2v1H6v2H5v-2H3v-1ZM37 5h2V3h1v2h2v1h-2v2h-1V6h-2Z"/><path fill="#ebc5ff" d="M34 13h1v-1h1v1h1v1h-1v1h-1v-1h-1ZM9 4h1v1H9Z"/></g>
<g class="tail"><path fill="#a794ea" d="M28 22h5v-2h2v-2h3v1h1v4h-2v2h-8Z"/><path fill="#d8c9ff" d="M36 18h2v1h1v2h-4v-2h1Z"/></g>
<path fill="#ae96ef" d="M12 17h18v3h2v4h1v3H10v-5h1v-3h1Z"/>
<path fill="#e1d6ff" d="M13 20h15v3h-1v3H14v-3h-1Z"/><path fill="#faf4ff" d="M17 21h8v5h-8Z"/>
<path fill="#d5c3ff" d="M11 25h5v-1h2v3h-7ZM25 24h3v1h3v2h-6Z"/>
<g class="head"><path fill="#ab91ea" d="M10 3h3v1h2v2h2v1h8V6h2V4h2V3h3v8h1v7h-2v2h-3v1H14v-1h-3v-2H9v-7h1Z"/>
<path fill="#e1d5ff" d="M10 2h3v1h2v2h2v1h8V5h2V3h2V2h3v8h1v6h-2v2h-3v1H14v-1h-3v-2H9v-6h1Z"/>
<path fill="#fff4ff" d="M10 2h3v1h-2v6h-1ZM16 6h10v1H16ZM29 2h3v1h-3Z"/><path fill="#f5acce" d="M12 5h1v1h1v1h1v1h-3ZM30 5h-1v1h-1v1h-1v1h3Z"/>
<path fill="#bca5f3" d="M18 7h2v2h-2Zm3 0h2v3h-2Zm3 0h1v1h-1Z"/><path fill="#fff3ff" d="M17 15h8v3h-8Z"/>
<g class="eyes" fill="#28213e"><path d="M14 11h2v4h-2ZM26 11h2v4h-2Z"/><path fill="white" d="M14 11h1v1h-1Zm12 0h1v1h-1Z"/></g>
<path fill="#372446" d="M18 15h1v1h1v-1h2v1h1v-1h1v1h-1v1h-1v-1h-2v1h-1v-1h-1Z"/><path fill="#f698bf" d="M11 15h3v1h-3Zm17 0h3v1h-3Z"/></g></svg>`
}

export { paths, mascot }
