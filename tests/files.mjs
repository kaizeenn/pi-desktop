/** Pratinjau file: gambar, Word, spreadsheet, slide, PDF, Markdown, kode, dan tautan dari percakapan. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, idle, js, model, project, run, screen, see, send, sleep, type, until } from './harness.mjs'

const ENTER = '\uE007'
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(
  join(home, '.pi/agent/models.json'),
  JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } })
)
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }] }))
cpSync(new URL('./files', import.meta.url), project, { recursive: true })
const photo = async (name) => {
  if (!process.argv[2]) return
  await sleep(1800)
  screen(join(process.argv[2], `${name}.png`))
}
const open = (name) => type('#address', join(project, name) + ENTER)
const views = () => js(`return document.querySelectorAll('.viewTab').length`)
const loaded = (name) => until(`${name} dimuat`, `return document.querySelector('.viewTab.active .cut').textContent === arguments[0] && document.querySelector('#address').value.endsWith(arguments[0]) && !document.querySelector('.loadingBar')`, name)

await run(async () => {
  await see('Selamat')
  await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await click('browser')

  await open('foto.png')
  await until('gambar', `return document.querySelector('.picture img')?.naturalWidth === 900`)
  const fit = await js(`return document.querySelector('.picture img').offsetWidth`)
  assert.ok(fit < 600, 'pas dengan panel')
  await click('zoomIn')
  assert.ok((await js(`return document.querySelector('.picture img').offsetWidth`)) > fit)
  await click('zoomFit')
  await sleep(300)
  await photo('file-1-gambar')

  await open('laporan é.docx')
  await until('dokumen', `return document.querySelector('.word')?.shadowRoot?.querySelectorAll('section.docx').length === 2`)
  const word = await js(`const r = document.querySelector('.word').shadowRoot; return r.textContent + r.querySelectorAll('table tr').length + r.querySelector('img').src.slice(0, 10)`)
  assert.match(word, /Laporan Kopi[^]*naik é✓ dua belas persen[^]*Februari[^]*Halaman dua[^]*3data:image/)
  await until('selebar panel', `return document.querySelector('.previewScroll').scrollWidth <= document.querySelector('.previewScroll').clientWidth + 1`)
  await sleep(500)
  await photo('file-2-word')

  await open('data.xlsx')
  await until('tabel', `return document.querySelectorAll('.sheet tbody tr').length === 200`)
  assert.deepEqual(await js(`return [...document.querySelectorAll('.sheet tbody tr')[3].querySelectorAll('td')].map((x) => x.textContent)`), ['Baris 3', '3', '2026-01-03', 'TRUE'])
  await js(`const e = document.querySelector('.sheet'); e.scrollTop = e.scrollHeight`)
  await until('baris berikutnya', `return document.querySelectorAll('.sheet tbody tr').length === 400`)
  await photo('file-3-tabel')
  await click('Ringkas')
  await until('lembar kedua', `return document.querySelector('.sheet').innerText.includes('99')`)
  await click('Kosong')
  await see('Lembar ini kosong.')

  await open('data.csv')
  await until('csv', `return [...document.querySelectorAll('.sheet td')].map((x) => x.textContent).join('/') === 'nama/kota/Ani; Budi/Bandung/Cici/baris\\ndua'`)

  await open('catatan.md')
  await until('markdown', `return document.querySelector('.written h1')?.textContent === 'Catatan'`)
  await click('mdSource')
  await until('sumber', `return document.querySelector('.cm-content')?.textContent.includes('# Catatan')`)
  // Berubah sendiri saat filenya ditulis ulang.
  writeFileSync(join(project, 'catatan.md'), '# Baru\n')
  await until('diperbarui', `return document.querySelector('.cm-content .cm-line')?.textContent === '# Baru'`)
  await click('mdSource')

  await open('kode.rs')
  await until('kode', `return document.querySelector('.cm-content .hljs-keyword')?.textContent === 'fn' && document.querySelector('.cm-content').textContent.includes('\`\`\`halo')`)
  await open('acak.bin')
  await see('Belum ada pratinjau untuk jenis file ini.')
  assert.equal(await views(), 7)
  await open('foto.png')
  assert.equal(await views(), 7, 'file yang sama memakai tab yang sama')
  console.log('✓ gambar, Word, spreadsheet, Markdown, dan kode')

  await open('laporan.pdf')
  await loaded('laporan.pdf')
  await sleep(2500)
  await photo('file-4-pdf')
  await open('lama.doc')
  const office = process.env.TANPA_OFFICE ? null : await loaded('lama.doc')
  await sleep(office === null ? 500 : 2500)
  await photo('file-5-doc')
  await open('rencana.pptx')
  if (office === null) {
    await until('isi slide', `return document.querySelectorAll('.slides section').length === 2 && document.querySelector('.slides').innerText.includes('Panen') && document.querySelector('.slides img')?.naturalWidth === 900`)
    assert.equal(await js(`return document.querySelector('.slides h2').textContent`), 'Rencana Kopi')
  } else await loaded('rencana.pptx')
  await sleep(office === null ? 300 : 2500)
  await photo('file-6-slide')
  console.log('✓ PDF dan dokumen kantor')
  await open('video.webm')
  await loaded('video.webm')
  await sleep(1500)
  await photo('file-7-video')

  // Dari percakapan: jalur di jawaban, gambar di jawaban, dan tool browser.
  for (let n = await views(); n > 0; n--) await js(`document.querySelector('.viewTab .square').click()`)
  await until('panel tertutup bersama tab terakhir', `return !document.querySelector('#browser')`)
  await send('ulangi Hasilnya di `data.xlsx`, bukan `tidak-ada.docx`. Lihat [catatan](catatan.md) ![grafik](foto.png)')
  await until('jalur bisa diklik', `return document.querySelectorAll('#thread .answer .fileLink').length === 1`)
  await until('gambar di jawaban', `return document.querySelector('#thread .embedded img')?.naturalWidth === 900`)
  await idle()
  await click('openFile')
  await until('terbuka dari percakapan', `return document.querySelector('.sheet td')?.textContent === 'Bulan'`)
  await js(`document.querySelector('#thread .answer a').click()`)
  await until('tautan', `return document.querySelector('.written h1')?.textContent === 'Baru'`)
  await sleep(400)
  await photo('file-8-percakapan')
  await send(`browser ${JSON.stringify({ action: 'open', url: `file://${project}/foto.png` })}`)
  await click('Izinkan sekali')
  await until('Pi menunjukkan file', `return document.querySelector('.picture img')?.naturalWidth === 900`)
  await idle()
  await click('browserPicture')
  await until('gambar terlampir', `return document.querySelector('#attachments img')`)
  console.log('✓ dari percakapan')
})
process.exit()
