import { tr } from './i18n'
import { mascot } from './icons'

/**
 * Gambar pet. `head` dan `body` hanya separuh kiri: 13 kolom, dicerminkan di tengah, satu huruf satu piksel.
 * E dan H masuk kelompok mata supaya bisa berkedip. `tail` digambar utuh di belakang badan dan bergoyang.
 */
interface Sprite {
  colors: Record<string, string>
  /** Baris pertama kepala dan badan, dalam piksel dari atas. */
  headTop: number
  bodyTop: number
  head: string[]
  body: string[]
  tail?: { x: number; y: number; rows: string[] }
  sparks?: [string, string]
}
const LEFT = 8
const row = (x: number, y: number, width: number) => `M${x} ${y}h${width}v1h-${width}z`

function paths(rows: string[], x: number, y: number, colors: Record<string, string>, only?: string, skip = '') {
  const parts: Record<string, string> = {}
  rows.forEach((line, dy) => {
    for (let i = 0; i < line.length; ) {
      let end = i + 1
      while (line[end] === line[i]) end++
      if (line[i] !== '.' && !skip.includes(line[i]) && (!only || only.includes(line[i])))
        parts[line[i]] = (parts[line[i]] ?? '') + row(x + i, y + dy, end - i)
      i = end
    }
  })
  return Object.entries(parts).map(([key, d]) => `<path fill="${colors[key]}" d="${d}"/>`).join('')
}
const whole = (rows: string[]) => rows.map((line) => line.padEnd(13, '.') + [...line.padEnd(13, '.')].reverse().join(''))

function draw({ colors, headTop, bodyTop, head, body, tail, sparks = ['#ffe4a0', '#ebc5ff'] }: Sprite) {
  const face = whole(head)
  return `<svg class="pet" viewBox="0 0 44 29" shape-rendering="crispEdges" aria-hidden="true">
<g class="spark"><path fill="${sparks[0]}" d="M4 10h1V8h1v2h2v1H6v2H5v-2H3v-1ZM37 5h2V3h1v2h2v1h-2v2h-1V6h-2Z"/><path fill="${sparks[1]}" d="M36 13h1v-1h1v1h1v1h-1v1h-1v-1h-1ZM5 3h1v1H5Z"/></g>
${tail ? `<g class="tail">${paths(tail.rows, tail.x, tail.y, colors)}</g>` : ''}${paths(whole(body), LEFT, bodyTop, colors)}
<g class="head">${paths(face, LEFT, headTop, colors, undefined, 'EH')}<g class="eyes">${paths(face, LEFT, headTop, colors, 'EH')}</g></g></svg>`
}

const dog: Sprite = {
  colors: { b: '#e9b872', l: '#f6d29a', w: '#fff6e8', d: '#9a5b34', D: '#7d4628', s: '#d49b56', E: '#2f1e1a', H: '#ffffff', n: '#3a2420', t: '#f58a9b', c: '#5b8def', g: '#ffd45e', p: '#f7b08d' },
  headTop: 2, bodyTop: 17,
  head: [
    '......lllllll',
    '..dddllbbbbbb',
    '.dddddbbbbbww',
    'ddddddbbbbbww',
    'ddddddbbbbbww',
    'dddddDbbbbbww',
    'dddddDbbbbbww',
    'dddddDbbbbbww',
    'dddddDbHEbbww',
    'dddddDbEEbwww',
    'DddddDbEEbwnn',
    'DddddDbEEwwnn',
    '.DddDsppwwwwn',
    '..DD.sbwwwnww',
    '......swwwwnn',
    '.......sswwtt',
    '...........tt'
  ],
  body: [
    '....sbbbbbbbb',
    '....ccccccccc',
    '...sbbbbwwwgg',
    '...sbbbwwwwgg',
    '..ssbbbwwwwww',
    '..ssbbbwwwwww',
    '..ssbbbwwwwww',
    '..slllbwwwwww',
    '..sllllsswwww',
    '..sllllssssss'
  ],
  tail: { x: 30, y: 14, rows: ['....bb..', '...bllb.', '...bllb.', '..sbll..', '.ssbb...', 'sssb....', 'sss.....'] }
}
const rabbit: Sprite = {
  colors: { b: '#f3ecf7', s: '#cbbcdc', w: '#ffffff', p: '#ffb3cd', E: '#4a2340', H: '#ffffff', n: '#f07fa8', m: '#8b6a8a', k: '#ffc6da' },
  headTop: 0, bodyTop: 18,
  head: [
    '....sbbb.....',
    '....bppb.....',
    '...sbppb.....',
    '...sbppb.....',
    '...sbppb.....',
    '...sbppb.....',
    '....bppbb....',
    '....bbppbbbbb',
    '...sbbbbbbbbb',
    '..sbbbbbbbbbb',
    '..sbbbbbbbbbb',
    '..sbbbHEbbbbb',
    '..sbbbEEbbbbb',
    '..sbbbEEbbwnn',
    '..sbbbEEbwwwn',
    '..sbkkkbbwwmw',
    '...sbkbbbwmwm',
    '....sbbbbbwww',
    '.....ssssssss'
  ],
  body: [
    '....sbbbbbbbb',
    '...sbbbbwwwww',
    '..sbbbbwwwwww',
    '..sbbbbwwwwww',
    '..sbbbbwwwwww',
    '..sbbbbwwwwww',
    '..swwwbbwwwww',
    '.swwwwwbbbwww',
    '.sssssssbssss'
  ],
  tail: { x: 30, y: 20, rows: ['..www.', '.wwwww', 'swwwww', 'sswww.', '.sss..'] }
}
const fox: Sprite = {
  colors: { b: '#f08a43', l: '#ffab62', s: '#cb6229', w: '#fff5ea', k: '#4a2a2c', E: '#2b1a20', H: '#ffffff', n: '#33202a', p: '#ffb59a' },
  headTop: 1, bodyTop: 17,
  head: [
    '..kk.........',
    '..kbk........',
    '..bbbb.......',
    '..bkkbb......',
    '..bkkkbbbbbbb',
    '..bbkkbblllll',
    '..bbbbbbbllll',
    '.sbbbbbbbbbbb',
    '.sbbbbbbbbbbb',
    '.sbbbbHEbbbbb',
    '.sbbbbEEbbbbb',
    '.wwbbbEEwbbbb',
    '.wwwwbEEwwbbb',
    '..wwwwwwwwwbn',
    '...wwwwwwwwnn',
    '....wwwwwwwwn',
    '......wwwwwkk',
    '........swwww'
  ],
  body: [
    '....sbbbwwwww',
    '....sbbbwwwww',
    '...sbbbbwwwww',
    '...sbbbbbwwww',
    '..ssbbbbbwwww',
    '..ssbbbbbbwww',
    '..sbbbbbbbwww',
    '..skkkkbbbbww',
    '..skkkksbbbbb',
    '...kkkkssssss'
  ],
  tail: { x: 29, y: 12, rows: ['......ww..', '.....wwww.', '....wwwwww', '....bbwwbb', '...sbbbbbb', '...sbbbbbb', '..ssbbbbb.', '..ssbbbb..', '.ssbbbb...', 'sssbbb....', 'sssb......'] }
}
const panda: Sprite = {
  colors: { w: '#fbfaff', s: '#cfcbe0', k: '#3a3550', K: '#292539', E: '#ffffff', H: '#17131f', n: '#29233a', p: '#ffb3c6', g: '#6cc26a', G: '#3f9450' },
  headTop: 2, bodyTop: 17,
  head: [
    '..kkkk.......',
    '.kkkkkkwwwwww',
    '.kkKkwwwwwwww',
    '.kkkwwwwwwwww',
    '..kwwwwwwwwww',
    '..swwwwwwwwww',
    '.swwwwwwwwwww',
    '.swwwwkkkwwww',
    '.swwwkkkkkwww',
    '.swwkkEHkkwww',
    '.swwkkHHkkwww',
    '.swwkkkkkwwnn',
    '.sswwkkkwwwwn',
    '..swppwwwwnww',
    '...swwwwwwwnn',
    '....sswwwwwww',
    '......sssssss'
  ],
  body: [
    '...Kkkkkkkkkk',
    '...Kkkkkkkkkk',
    '..Kkkkkwwwwww',
    '..Kkkkwwwwwww',
    '..Kkkkwwwwwww',
    '..Kkkwwwwwwww',
    '..swwwwwwwwww',
    '.KkkkkwwwwwwW',
    '.Kkkkkkswwwww',
    '.KKkkkkssssss'
  ].map((line) => line.replaceAll('W', 'w')),
  tail: { x: 31, y: 11, rows: ['....gg.', '...ggG.', '.g.gG..', '.ggG...', '..Gg...', '..G.gg.', '..Ggg..', '.GG....', '.G.....', '.G.....', 'GG.....', 'G......'] }
}
const penguin: Sprite = {
  colors: { b: '#41528f', s: '#2f3c70', l: '#5a6eb3', w: '#fbfcff', g: '#dbe4f7', E: '#1b1d33', H: '#ffffff', o: '#ffb03f', O: '#e8872b', p: '#ffb3c6', r: '#ef6277', R: '#c9455d' },
  headTop: 2, bodyTop: 17,
  head: [
    '........lllll',
    '......lllbbbb',
    '.....llbbbbbb',
    '....lbbbbbbbb',
    '....bbbbbbbbb',
    '...sbbwwwbbbb',
    '...sbwwwwwbbb',
    '...sbwwwwwwbb',
    '...sbwHEwwwww',
    '...sbwEEwwwww',
    '...sbwEEwwwoo',
    '...sbwEEwwooo',
    '...sbpppwwwOO',
    '...ssbwwwwwww',
    '....sbbwwwwww'
  ],
  body: [
    '....rrrrrrrrr',
    '...RrrrrrrRRR',
    '..sbbwwwwwwww',
    '.sbbbwwwwwwww',
    '.sbbbwwwwwwww',
    '.sbbbwwwwwwww',
    '.ssbbwwwwwwww',
    '..ssbgwwwwwww',
    '....ssggwwwww',
    '....ooooossss',
    '....OoooO....'
  ],
  tail: { x: 30, y: 16, rows: ['..rr...', 'rrrrr..', 'rrrrrr.', '...rrrr', '...Rrrr', '....RRR'] }
}
const frog: Sprite = {
  colors: { b: '#79c95b', l: '#9be07a', s: '#4f9c43', w: '#f3fbd9', y: '#e4f2ae', E: '#20301f', H: '#ffffff', W: '#ffffff', p: '#ff9e9e', m: '#33632f' },
  headTop: 4, bodyTop: 18,
  head: [
    '...llllll....',
    '..llWWWWbb...',
    '..lWWHEEWb...',
    '..lWWEEEWb...',
    '..lWWEEEWbbbb',
    '..bbWWWWbllll',
    '..bbbbbbbbbbb',
    '.sbbbbbbbbbbb',
    '.sbbbbbbbbbmb',
    '.sbbmbbbbbbbb',
    '.sbppmmbbbbbb',
    '.sbppyymmmmmm',
    '..sbyyyyyyyyy',
    '...ssyyyyyyyy',
    '.....ssssssss'
  ],
  body: [
    '....sbbyyyyyy',
    '...sbbyyyyyyy',
    '..sbbbyyyyyyy',
    '.sbbbbyyyyyyy',
    'sbllbbbyyyyyy',
    'sblllbbyyyyyy',
    'sbbllbsbyyyyy',
    '.ssbbblllssss',
    '.llllslllll..'
  ]
}
const robot: Sprite = {
  colors: { b: '#c9d3ea', l: '#eef2fc', s: '#8f9cc0', d: '#6b779c', k: '#20264a', K: '#2d3663', E: '#6df0ff', H: '#d8fcff', p: '#ff8fb3', r: '#ff7a8a', y: '#ffd45e', m: '#6df0ff' },
  headTop: 0, bodyTop: 18,
  head: [
    '...........rr',
    '...........rr',
    '............d',
    '............d',
    '....lllllllll',
    '...llbbbbbbbb',
    '...lbbbbbbbbb',
    '...lbkkkkkkkk',
    '.ddlbkKKKKKKK',
    '.sdlbkKHEKKKK',
    '.sdlbkKEEKKKK',
    '.sdlbkKEEKKKK',
    '.sdlbkKEEKKKK',
    '.ddsbkKKKKmKK',
    '...sbkppKKKmm',
    '...sbkkkkkkkk',
    '...ssbbbbbbbb',
    '....sssssssss'
  ],
  body: [
    '..........ddd',
    '....lllllllll',
    '..ddlbbbbbbbb',
    '.ssdlbbkkkkkk',
    '.sd.lbbkrrkyy',
    '.sd.sbbkkkkkk',
    '.ll.sbbbbbbbb',
    '....sssssssss',
    '.....dd......',
    '....ddddd....'
  ]
}

export interface Pet {
  id: string
  name: string
  /** Sapaan saat pet diklik. */
  hello: string
  art: string
}
export const PETS: Pet[] = [
  { id: 'kucing', name: tr('Kucing'), hello: tr('Miaw!'), art: mascot() },
  { id: 'anjing', name: tr('Anjing'), hello: tr('Guk guk!'), art: draw(dog) },
  { id: 'kelinci', name: tr('Kelinci'), hello: tr('Hop hop!'), art: draw(rabbit) },
  { id: 'rubah', name: tr('Rubah'), hello: tr('Yip yip!'), art: draw(fox) },
  { id: 'panda', name: tr('Panda'), hello: tr('Nyam nyam!'), art: draw(panda) },
  { id: 'pinguin', name: tr('Pinguin'), hello: tr('Kwek!'), art: draw(penguin) },
  { id: 'katak', name: tr('Katak'), hello: tr('Kung kung!'), art: draw(frog) },
  { id: 'robot', name: tr('Robot'), hello: tr('Bip bop!'), art: draw(robot) }
]
/** `undefined` kalau pet disembunyikan; id yang tidak dikenal kembali ke kucing. */
export const petOf = (id: string) => (id === 'tanpa' ? undefined : (PETS.find((pet) => pet.id === id) ?? PETS[0]))
