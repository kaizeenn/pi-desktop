/** Dua percakapan berdampingan, dengan pi asli dan model tiruan. Jalankan: `node tests/split.mjs [folder-gambar]`. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, drag, home, js, launch, model, press, project, quit, resize, run, second, see, shot, sleep, type, until } from './harness.mjs'

const CTRL = '\uE009'
const ENTER = '\uE007'
const saved = join(config, 'settings.json')
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({
  providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } }
}))
writeFileSync(saved, JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }, { name: 'proyek-dua', path: second }] }))

const panes = () => js(`return [...document.querySelectorAll('.pane')].map((p) => ({ focus: p.classList.contains('focus'), draft: p.querySelector('#msg').value, text: p.innerText }))`)
const ready = () => until('pi siap', `return [...document.querySelectorAll('[data-do=models]')].every((b) => !b.disabled)`)
const kiri = '.pane:first-child'
const kanan = '.pane:last-child'

await run(async () => {
  await see('Selamat malam,')
  await ready()
  await type('#msg', `jelaskan proyek${ENTER}`)
  await see('Proyek ini punya dua bagian')
  await press(CTRL, '\\')
  await until('dua sisi', `return document.querySelectorAll('.pane').length === 2`)
  await ready()
  assert.equal((await panes())[1].focus, true, 'sisi baru langsung dipakai')
  await shot('split-2-kosong')

  await type(`${kanan} #msg`, 'draf kanan')
  await type(`${kiri} #msg`, 'draf kiri')
  let now = await panes()
  assert.deepEqual([now[0].draft, now[1].draft, now[0].focus], ['draf kiri', 'draf kanan', true])

  // Keduanya bekerja bersamaan, dan izin muncul di sisinya masing-masing.
  await js(`document.querySelectorAll('.pane #msg').forEach((e) => e.select())`)
  await type(`${kanan} #msg`, `${CTRL}a${CTRL}tulis file${ENTER}`)
  await see('Tindakan ini belum diizinkan.', kanan)
  await type(`${kiri} #msg`, `${CTRL}a${CTRL}jelaskan lagi${ENTER}`)
  await until('kiri menjawab', `return document.querySelector('${kiri}').innerText.split('Proyek ini punya').length === 3`)
  assert.ok(!(await panes())[0].text.includes('belum diizinkan'))
  await shot('split-3-kerja')
  await click('Izinkan sekali', kanan)
  await see('Selesai:', kanan)

  await type(`${kiri} #msg`, 'tersimpan')
  await sleep(500)
  assert.deepEqual(JSON.parse(readFileSync(saved)).panes, [0, 1])
  await quit()
  await sleep(700)
  await launch()
  await until('dua sisi dipulihkan', `return document.querySelectorAll('.pane').length === 2 && document.querySelector('${kiri} #msg').value === 'tersimpan'`)
  await see('Selesai:', kanan)

  const width = () => js(`return document.querySelector('${kiri}').offsetWidth`)
  const before = await width()
  await js(`document.querySelector('[role=separator]').focus()`)
  await press('\uE012\uE012\uE012')
  assert.ok((await width()) < before, 'pembatas bisa digeser')

  await resize(660, 525)
  assert.equal(await js(`return [...document.querySelectorAll('.pane')].filter((p) => p.checkVisibility()).length`), 1, 'jendela sempit menampilkan satu sisi')
  assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth`))
  await resize(1360, 860)
  await click('closePane', kiri)
  await until('satu sisi', `return document.querySelectorAll('.pane').length === 1`)
  assert.equal(await js(`return document.querySelectorAll('.tab').length`), 2, 'tabnya tetap ada')
  await press(CTRL, '\\')
  await until('pintasan membagi layar', `return document.querySelectorAll('.pane').length === 2`)
  await click('close')
  await until('menutup tab menutup sisinya', `return document.querySelectorAll('.pane').length === 1 && document.querySelectorAll('.tab').length === 1`)
  console.log('✓ layar terbagi')

  // ---------- tarik ----------
  const heads = () => js(`return [...document.querySelectorAll('.paneHead .cut')].map((e) => e.innerText)`)
  const row = (text) => `[...document.querySelectorAll('#sidebar .chatlink')].find((e) => e.innerText.includes('${text}'))`
  const tab = (text) => `[...document.querySelectorAll('.tabName')].find((e) => e.innerText.includes('${text}'))`
  const titles = async (...want) => {
    await until(`sisi ${want.join(' | ')}`, `const h = [...document.querySelectorAll('.paneHead .cut')].map((e) => e.innerText); return arguments[0].every((w, i) => h[i]?.includes(w)) && h.length === arguments[0].length`, want)
  }
  const left = await js(`return document.querySelector('.tab').innerText.trim()`)
  const [here, there] = left.includes('jelaskan') ? ['jelaskan proyek', 'tulis file'] : ['tulis file', 'jelaskan proyek']
  await drag(row(there), 0.8, async () => {
    await see('Buka di kanan', '#dropSide')
    await shot('tarik-1-percakapan')
  })
  await titles(here, there)
  await drag(tab(there), 0.2)
  await titles(there, here)
  assert.equal(await js(`return document.querySelectorAll('.tab').length`), 2, 'menarik tidak membuat tab ganda')

  await click('new')
  await until('tab ketiga', `return document.querySelectorAll('.tab').length === 3`)
  await drag(tab(here), 0.8, () => shot('tarik-2-tab'))
  assert.ok((await heads())[1].includes(here), 'tab yang ditarik mengganti sisi tujuan')

  // Kembali ke satu layar, lalu tarik tab yang tidak aktif ke kiri.
  await click('closePane', kiri)
  await until('satu sisi', `return document.querySelectorAll('.pane').length === 1`)
  await drag(tab(there), 0.2)
  await titles(there, here)

  // Dilepas di luar area atau dibatalkan: tidak terjadi apa-apa, dan tidak dianggap klik.
  await click('closePane', kiri)
  await until('satu sisi', `return document.querySelectorAll('.pane').length === 1`)
  await drag(tab(there), 0.8, () => press('\uE00C'))
  await drag(tab(there), -0.1)
  await sleep(300)
  assert.equal((await panes()).length, 1)
  assert.ok((await js(`return document.querySelector('.tab.active').innerText`)).includes(here))
  assert.equal(await js(`return !!document.querySelector('#dropSide, #dragGhost, .dragging')`), false)
  await js(`(${tab(there)}).click()`)
  await until('klik biasa tetap jalan', `return document.querySelector('.tab.active').innerText.includes('${there}')`)
  console.log('✓ tarik tab dan percakapan ke kiri atau kanan')
})
