/** Mode sederhana: proses kerja Pi jadi satu baris, sedangkan jawaban, perubahan file, dan permintaan izin tetap terlihat. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, idle, js, model, press, project, run, see, send, shot, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a', reasoning: true }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto' }))
writeFileSync(join(project, 'catatan.md'), 'isi catatan\n')
const cards = () => js(`return document.querySelectorAll('.toolCard').length`)
const labels = () => js(`return [...document.querySelectorAll('.steps > button')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`)

await run(async () => {
  await see('Selamat malam,'); await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await send('riset usb')
  await until('langkah berjalan disebut', `return document.querySelector('.steps .spinner') && /sleep 2/.test(document.querySelector('.steps:has(.spinner)').innerText)`)
  assert.equal(await js(`return document.querySelectorAll('.toolCard, .thinking').length`), 0, 'tidak ada kartu selama bekerja')
  await shot('berjalan')
  await see('kandidatnya jelas'); await idle()
  const text = await js(`return document.querySelector('#thread').innerText`)
  assert.ok(text.includes('Aku cek dulu datanya, ya.') && !text.includes('rahasia-gagal') && !text.includes('Pikiran panjang'), text)
  const [first, second] = await labels()
  assert.match(first, /^4 langkah kerja \d+ dtk 1 gagal$/); assert.equal(second, '1 langkah')
  assert.equal(await cards(), 1, 'hanya perubahan file yang terlihat')
  await shot('selesai')
  await click('steps')
  await until('terbuka', `return document.querySelectorAll('.steps .toolCard.folded').length === 4`)
  await js(`document.querySelectorAll('.steps .toolHead')[2].click()`); await see('rahasia-gagal')
  await shot('dibuka')
  await click('steps'); await until('tertutup', `return !document.querySelector('.steps .toolCard')`)
  console.log('✓ proses kerja jadi satu baris dan bisa dibuka')

  // Menggulir ke atas: ada tombol kembali ke bawah, dengan tanda saat Pi masih bekerja dan saat selesai.
  const up = () => js(`const e = document.querySelector('#thread'); e.dispatchEvent(new WheelEvent('wheel', { deltaY: -900, bubbles: true })); e.scrollTop -= 900`)
  const under = () => js(`const e = document.querySelector('#thread'); return e.scrollHeight - e.scrollTop - e.clientHeight`)
  for (const n of [1, 2]) { await send(`ulangi ${'baris panjang '.repeat(14).trim()}`); await idle() }
  assert.equal(await js(`return document.querySelectorAll('#thread article').length`), 3, 'tiga giliran')
  assert.equal(await js(`return !!document.querySelector('.toBottom')`), false, 'di bawah tidak perlu tombol')
  await up(); await until('panah saja', `return document.querySelector('.toBottom')?.innerText.trim() === ''`); await shot('panah')
  await send('riset lagi'); await until('mulai', `return document.querySelector('.steps .spinner')`); await up()
  await until('tanda bekerja', `return document.querySelector('.toBottom .spinner') && document.querySelector('.toBottom').innerText.includes('Pi sedang bekerja')`)
  const [button, box] = await js(`return ['.toBottom', '#composer'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top, r.bottom] })`)
  assert.ok(Math.abs(button[0] - box[0]) < 12 && button[2] < box[1], `di tengah, di atas kotak pesan: ${button} ${box}`)
  const sizes = await js(`return ['.toBottom', '.toBottom .spinner'].map((s) => { const e = document.querySelector(s); return [e.offsetWidth, e.offsetHeight] })`)
  assert.ok(sizes[0][0] < 260 && sizes[0][1] < 46 && sizes[1][0] === sizes[1][1], `ukuran tombol: ${sizes}`)
  await shot('panah-bekerja')
  await until('jawaban baru', `return document.querySelector('.toBottom')?.innerText.includes('Jawaban baru')`); await shot('panah-baru')
  await click('bottom'); await until('tombol hilang', `return !document.querySelector('.toBottom')`)
  assert.ok((await under()) < 5)
  // Menggulir ke atas selagi teks terus masuk tidak pernah ditarik kembali ke bawah.
  await send('cerita panjang'); await until('menulis', `return document.querySelector('#thread article:last-child').innerText.split('kata').length > 5`)
  let tries = 0
  while (tries < 20 && (await js(`return !!document.querySelector('.tab.active .spinner')`))) {
    await up(); await sleep(90)
    assert.ok((await under()) > 300, `ditarik kembali pada percobaan ${tries}: ${await under()}`)
    await click('bottom'); await sleep(40); tries++
  }
  assert.ok(tries >= 5, `hanya ${tries} percobaan`)
  console.log(`✓ panah ke bawah, ${tries}x menggulir saat Pi menulis`); await idle()

  await press('\uE009', ','); await click('page:1')
  await js(`const c = [...document.querySelectorAll('#prefs button, #prefs label, #prefs option')].find((e) => e.textContent.trim() === 'Lengkap'); c.scrollIntoView({ block: 'center' }); if (c.tagName === 'OPTION') { c.parentElement.value = c.value; c.parentElement.dispatchEvent(new Event('change', { bubbles: true })) } else c.click()`)
  await until('tersimpan', `return document.querySelector('#prefs').innerText.includes('Setiap perintah dan hasilnya')`)
  await shot('pengaturan')
  await click('dismissPrefs')
  await until('semua kartu', `return !document.querySelector('.steps') && document.querySelectorAll('.toolCard').length >= 12`).catch(() => {})
  const all = await js(`return [document.querySelectorAll('.steps').length, ...[...document.querySelectorAll('.toolCard')].map((e) => e.innerText.replace(/\\s+/g, ' ').slice(0, 45))]`)
  assert.ok(all[0] === 0 && all.length === 13, `kartu: ${JSON.stringify(all)}`)
  assert.equal(JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8')).prefs.brief, false)
  console.log('✓ mode lengkap menampilkan semuanya')
})
