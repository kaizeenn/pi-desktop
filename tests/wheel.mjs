/** Roda mouse sungguhan (xdotool, bukan perintah dari halaman) di setiap tempat yang bisa digulir. Hanya X11. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, js, model, press, project, run, see, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto' }))
const folder = join(home, '.pi/agent/sessions/--panjang--')
mkdirSync(folder, { recursive: true })
const COUNT = 60
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
const messages = Array.from({ length: COUNT }, (_, i) => [
  { role: 'user', content: `Tanya nomor ${i}.${i ? '' : '\n\n<selected_code file="/x/a.ts" lines="1-2">\nrahasia kode\n</selected_code>'}` },
  { role: 'assistant', api: 'openai-completions', provider: 'uji', model: 'model-a', usage, stopReason: 'stop', content: [{ type: 'text', text: `Jawab nomor ${i}. ${'Isi penjelasan. '.repeat(40)}\n\n## Judul ${i}\n\n1. satu\n\n   lanjutan\n\n2. dua\n\n\`\`\`js\nconst a = ${i}\n\n# bukan judul\n\`\`\`\n\nPenutup ${i}.` }] }
]).flat()
writeFileSync(join(folder, 'panjang.jsonl'), [{ type: 'session', version: 3, id: 'panjang', timestamp: '2026-01-01T00:00:00Z', cwd: project },
  ...messages.map((message, i) => ({ type: 'message', id: `m${i}`, parentId: i ? `m${i - 1}` : null, timestamp: '2026-01-01T00:00:00Z', message: { ...message, timestamp: i + 1 } }))
].map((x) => JSON.stringify(x)).join('\n') + '\n')

writeFileSync(join(project, 'panjang.txt'), Array.from({ length: 400 }, (_, i) => `baris ${i}`).join('\n'))
for (let i = 0; i < 40; i++) {
  const lines = [{ type: 'session', version: 3, id: `s${i}`, timestamp: '2026-01-01T00:00:00Z', cwd: project }, { type: 'message', id: 'a', parentId: null, timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: `lama ${i}`, timestamp: 1 } }]
  writeFileSync(join(folder, `s${i}.jsonl`), lines.map((x) => JSON.stringify(x)).join('\n') + '\n')
  utimesSync(join(folder, `s${i}.jsonl`), 1e9 + i, 1e9 + i)
}
const x = (...args) => execFileSync('xdotool', args.map(String))
const wheel = async (button, times = 4) => { x('click', '--repeat', times, '--delay', 30, button); await settle() }
/** Tanpa GPU, posisi yang disetel atau digulir baru diterapkan beberapa bingkai kemudian. */
const settle = async () => {
  for (let last = null, same = 0; same < 4; await sleep(150)) {
    const now = await js(`return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done([...document.querySelectorAll('*')].reduce((sum, e) => sum + e.scrollTop, 0)))))`)
    same = now === last ? same + 1 : 0
    last = now
  }
}
/** Yang tergulir di bawah mouse, dari elemen `selector` atau induk terdekatnya yang bisa digulir. */
async function rolls(name, selector) {
  const find = `let e = document.querySelector(${JSON.stringify(selector)}); while (e && !(e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement;`
  await until(`${name} bisa digulir`, `${find} return !!e`)
  const [left, top] = await js(`${find} window.__e = e; const r = e.getBoundingClientRect(); e.scrollTop = (e.scrollHeight - e.clientHeight) / 2; return [r.x + r.width / 2, r.y + r.height / 2]`)
  x('mousemove', Math.round(left), Math.round(top))
  await settle()
  const at = () => js(`return window.__e.scrollTop`)
  const start = await at()
  await wheel(4)
  const up = await at()
  assert.ok(up < start, `${name} ke atas: ${start} → ${up}`)
  await wheel(5, 8)
  assert.ok((await at()) > up, `${name} ke bawah`)
  console.log('✓ ' + name)
}

await run(async () => {
  await see('Selamat')
  await click('history')
  await until('daftar penuh', `return document.querySelectorAll('#sidebar .hrow').length > 30`)
  await rolls('daftar percakapan', '#sidebar .hrow')
  await js(`[...document.querySelectorAll('.hrow button')].find((e) => e.textContent.includes('Tanya nomor 0')).click()`)
  await see(`Penutup ${COUNT - 1}.`)
  await rolls('percakapan', '#thread')
  // Dari paling bawah, satu putaran kecil tidak ditarik kembali ke bawah.
  await js(`const e = document.querySelector('#thread'); e.scrollTop = e.scrollHeight`)
  await settle()
  const end = await js(`return document.querySelector('#thread').scrollTop`)
  await wheel(4, 1)
  assert.ok((await js(`return document.querySelector('#thread').scrollTop`)) < end, 'lepas dari ujung bawah')
  await wheel(4, 120)
  assert.ok((await js(`return document.querySelectorAll('#thread article').length`)) > 20, 'pesan lama menyusul')
  console.log('✓ dari ujung bawah sampai pesan lama')
  for (const [page, name] of [[0, 'Umum'], [1, 'Tampilan'], [3, 'Izin'], [10, 'Data'], [11, 'Tentang']]) {
    if (!(await js(`return document.querySelector('#prefs').open`))) await press('\uE009', ',')
    await click(`page:${page}`)
    await sleep(200)
    if (await js(`const e = document.querySelector('#page'); return e.scrollHeight > e.clientHeight + 40`)) await rolls(`pengaturan ${name}`, '#page')
  }
  await click('dismissPrefs')
  await click('search')
  await rolls('hasil pencarian', '#results .hrow')
  await click('dismiss')
  await press('\uE009', 'p')
  await until('pencari file', `return document.querySelector('#modal').open`)
  await js(`const e = document.querySelector('#modal input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, 'panjang.txt'); e.dispatchEvent(new Event('input', { bubbles: true }))`)
  await sleep(600)
  await press('\uE007')
  await until('editor terbuka', `return document.querySelector('.cm-scroller')`)
  await rolls('editor', '.cm-scroller')
})
process.exit()
