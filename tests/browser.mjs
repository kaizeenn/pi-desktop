/** Browser bawaan: dipakai pengguna dan dikendalikan Pi, dengan situs uji lokal. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { click, config, home, idle, js, model, project, run, screen, see, send, shot, sleep, type, until } from './harness.mjs'

const ENTER = '\uE007'
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(
  join(home, '.pi/agent/models.json'),
  JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a', input: ['text', 'image'] }] } } })
)
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], prefs: { brief: false } }))

const seen = []
const html = (body) => `<!doctype html><meta charset="utf-8"><title>Toko Uji</title><body style="font:18px sans-serif;background:#fff">${body}`
const PAGES = {
  '/': html(`<h1>Toko Kopi</h1><p>Selamat datang <b>pembeli</b> é✓</p><p style="display:none">teks tersembunyi</p>
    <form action="/cari"><label>Cari kopi <input name="q"></label><label>Sandi <input type="password" value="rahasia123"></label>
    <select name="ukuran"><option value="s">Kecil</option><option value="l">Besar</option></select><button>Cari</button></form>
    <button id="beli" onclick="alert('Yakin?'); document.title = 'Dibeli ' + typeof window.__TAURI_INTERNALS__ + typeof window.piPage; this.textContent = 'Terbeli'">Beli</button>
    <a href="/dua" target="_blank">Halaman dua</a> <a href="/pindah">Situs lain</a> <a href="/berkas">Unduh</a>`),
  '/tikus': `<!doctype html><title>Tikus</title><body style="margin:0;background:#fff;font:16px sans-serif">
    <canvas id="c" width="300" height="120" style="display:block;background:#eee"></canvas>
    <style>#sub{display:none} #menu:hover #sub{display:block}</style><div id="menu" onclick="0" style="width:200px;height:60px;background:#cdf">Menu<div id="sub">Isi menu rahasia</div></div>
    <input type="range" id="geser" min="0" max="100" value="0" style="display:block;width:300px;margin:0;height:40px" aria-label="Volume">
    <div id="a" draggable="true" style="width:120px;height:40px;background:#fda" onclick="0">Kartu</div><div id="b" style="width:300px;height:60px;background:#ada" onclick="0">Kotak</div>
    <p id="log"></p><script>
      const say = (x) => (log.textContent += x + ' ')
      for (const t of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']) c.addEventListener(t, (e) => say(t + ':' + e.offsetX + ',' + e.offsetY + ':' + e.isTrusted))
      geser.oninput = () => (document.title = 'Volume ' + geser.value)
      a.ondragstart = (e) => e.dataTransfer.setData('text/plain', 'kartu')
      b.ondragover = (e) => e.preventDefault()
      b.ondrop = (e) => say('jatuh:' + e.dataTransfer.getData('text/plain'))
    </script>`,
  '/dua': html('<h1>Halaman kedua</h1>')
}
const site = createServer((req, res) => {
  seen.push(req.url)
  if (req.url === '/pindah') return res.writeHead(302, { location: `http://localhost:${site.address().port}/rahasia` }).end()
  if (req.url === '/berkas') return res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="kopi.zip"' }).end('isi')
  if (req.url === '/rahasia') return res.end(html('<h1>Saldo 999</h1>'))
  res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'masuk=ya; Max-Age=9999' })
  res.end(PAGES[req.url.split('?')[0]] ?? html(`<h1>Hasil</h1><p>${decodeURIComponent(req.url)}</p><p>cookie ${req.headers.cookie}</p>`))
})
await new Promise((ready) => site.listen(0, '0.0.0.0', ready))
const host = `127.0.0.1:${site.address().port}`

/** Suruh Pi memakai tool browser, lalu kembalikan jawaban tool yang diterima model. */
const pi = async (input, answer) => {
  const before = model.requests.length
  await send(`browser ${JSON.stringify(input)}`)
  if (answer) await click(answer)
  for (let i = 0; i < 300; i++) {
    // Gambar dikirim pi sebagai pesan tambahan setelah jawaban tool.
    const messages = model.requests.at(-1)?.messages ?? []
    const at = messages.findLastIndex((m) => m.role === 'tool')
    if (model.requests.length >= before + 2 && at >= messages.length - 2) {
      await idle()
      const { content } = messages[at]
      return { text: typeof content === 'string' ? content : content.map((b) => b.text ?? '').join(''), all: JSON.stringify(messages.slice(at)) }
    }
    await sleep(60)
  }
  await shot('gagal')
  throw new Error(`Pi tidak selesai: ${JSON.stringify(input)}\n${await js('return document.body.innerText')}`)
}
const ref = (page, name) => +new RegExp(`\\[(\\d+)\\] [^\\n[]*"${name}"`).exec(page.text)[1]
const photo = (name) => process.argv[2] && screen(join(process.argv[2], `${name}.png`))

const views = () => js(`return document.querySelectorAll('.viewTab').length`)

await run(async () => {
  await see('Selamat')
  await until('siap', `return !document.querySelector('[data-do=models]').disabled`)

  // Pengguna membuka sendiri.
  await click('browser')
  await type('#address', host + ENTER)
  await until('halaman terbuka', `return document.querySelector('#address').value.includes(arguments[0]) && !document.querySelector('.loadingBar')`, host)
  await sleep(500)
  await sleep(1500)
  photo('browser-1')
  await click('browserPicture')
  await until('tangkapan terlampir', `return document.querySelector('#attachments img')`)
  await click('removeFile:0')
  // Tab baru di dalam browser yang sama; tab pertama tetap hidup.
  await click('newView')
  await until('alamat kosong', `return document.querySelector('#address')?.value === ''`)
  await type('#address', host + '/dua' + ENTER)
  await until('tab kedua terbuka', `return document.querySelector('#address').value.endsWith('/dua')`)
  assert.equal(await views(), 2)
  await js(`document.querySelectorAll('.viewTab [role=tab]')[0].click()`)
  await until('kembali ke tab pertama', `return !document.querySelector('#address').value.endsWith('/dua')`)
  photo('browser-1-tab')
  await click('closeBrowser')
  await until('tertutup', `return !document.querySelector('#browser')`)
  await click('browser')
  assert.equal(await views(), 2, 'tab tetap ada setelah panel ditutup')
  await js(`document.querySelectorAll('.viewTab')[1].querySelector('.square').click()`)
  assert.equal(await views(), 1)
  await click('closeBrowser')
  console.log('✓ dipakai sendiri, dengan tab')

  // Pi meminta izin dulu; menolak berarti tidak ada yang dibuka.
  const visits = seen.length
  await send(`browser ${JSON.stringify({ action: 'open', url: host })}`)
  await see(`Situs: ${host}`)
  assert.equal(seen.length, visits)
  await shot('browser-2-izin')
  await click('Tolak')
  await idle()
  assert.equal(seen.length, visits, 'yang ditolak tidak dibuka')
  assert.ok(!(await js(`return !!document.querySelector('#browser')`)))

  let page = await pi({ action: 'open', url: host }, 'Izinkan sekali')
  assert.match(page.text, /# Toko Kopi\nSelamat datang pembeli é✓/)
  const [wide, tall] = await js(`const r = document.querySelector('#browserView').getBoundingClientRect(); return [r.width, r.height]`)
  assert.match(page.text, new RegExp(`Scroll: 0-${tall} of`), `${wide}x${tall}\n${page.text}`)
  assert.ok(!/tersembunyi|rahasia123/.test(page.text), page.text)
  assert.ok(await js(`return !!document.querySelector('#browser')`), 'panel terbuka sendiri')
  assert.equal(await views(), 2, 'Pi memakai tabnya sendiri')
  await pi({ action: 'read' }) // sudah pernah dibuka dengan izin, jadi tidak bertanya lagi

  // Klik butuh izin, dan menyebut elemennya. Lalu seluruh situs diizinkan.
  await send(`browser ${JSON.stringify({ action: 'click', ref: ref(page, 'Beli') })}`)
  await see('Klik → “Beli”')
  await sleep(300)
  photo('browser-3-klik')
  await click(`Izinkan di ${host}`)
  await see('Yakin?', '.codeCard, article')
  await idle()
  page = await pi({ action: 'read' })
  assert.match(page.text, /Page: Dibeli undefinedundefined/, 'situs tidak bisa menyentuh aplikasi')
  assert.match(page.text, /"Terbeli"/)
  console.log('✓ izin, klik, dan dialog halaman')

  page = await pi({ action: 'select', ref: ref(page, '(?:ukuran|Kecil[^"]*)'), text: 'besar' })
  page = await pi({ action: 'type', ref: ref(page, 'Cari kopi'), text: 'arabika & susu', submit: true })
  assert.match(page.text, /\/cari\?q=arabika & susu&ukuran=l|\/cari\?q=arabika\+&\+susu&ukuran=l/, page.text)
  assert.match(page.text, /cookie masuk=ya/)
  page = await pi({ action: 'back' })
  page = await pi({ action: 'click', ref: ref(page, 'Halaman dua') })
  assert.match(page.text, /This opened a new tab\.[^]*# Halaman kedua/)
  assert.equal(await views(), 3)
  const list = await pi({ action: 'tabs' })
  assert.match(list.text, /  1\. Toko Uji - http[^]*  2\. [^]*\* 3\. Toko Uji - http.*\/dua/, list.text)
  // Pengguna pindah tab: nomor elemen lama tidak boleh mengenai halaman lain.
  await js(`document.querySelectorAll('.viewTab [role=tab]')[0].click()`)
  await sleep(300)
  assert.match((await pi({ action: 'click', ref: 5 })).text, /different tab/)
  page = await pi({ action: 'tab', text: '3' })
  assert.match(page.text, /# Halaman kedua/)
  assert.match((await pi({ action: 'tab', text: '9' })).text, /no tab "9"/)
  const picture = await pi({ action: 'screenshot' })
  assert.match(picture.all, /data:image\/png;base64,/)
  await until('gambar di percakapan', `const i = [...document.querySelectorAll('#thread .images img')].at(-1); return i && i.naturalWidth > 100`)
  assert.match((await pi({ action: 'click', ref: 99 })).text, /no element \[99\]/)
  console.log('✓ mengisi formulir, tab baru, dan memotret')

  // Mouse: kanvas, menu hover, slider, dan seret-lepas.
  page = await pi({ action: 'open', url: `${host}/tikus` })
  await js(`document.querySelector('#msg').focus()`)
  assert.match((await pi({ action: 'click', x: 120, y: 70 })).text, /mousedown:120,70:true mouseup:120,70:true click:120,70:true/)
  await sleep(300)
  await photo('browser-7-kursor')
  assert.match((await pi({ action: 'click', x: 40, y: 30, text: 'double' })).text, /dblclick:40,30:true/)
  assert.match((await pi({ action: 'click', x: 50, y: 20, text: 'right' })).text, /contextmenu:50,20:true/)
  assert.equal(await js(`return document.activeElement.id`), 'msg', 'papan ketik tetap di kolom pesan')
  assert.match((await pi({ action: 'click', x: 5000, y: 20 })).text, /outside the visible page/)
  assert.ok(!page.text.includes('Isi menu'))
  page = await pi({ action: 'hover', ref: ref(page, 'Menu') })
  assert.match(page.text, /Isi menu rahasia/)
  page = await pi({ action: 'hover', x: 400, y: 20 })
  page = await pi({ action: 'drag', x: 8, y: 200, toX: 150, toY: 200 })
  assert.match(page.text, /Page: Volume (4[5-9]|5[0-5])/, page.text)
  page = await pi({ action: 'drag', ref: ref(page, 'Kartu'), toRef: ref(page, 'Kotak') })
  assert.match(page.text, /jatuh:kartu/)
  console.log('✓ kursor Pi: klik titik, hover, slider, dan seret')

  // Pengguna mengambil alih di tengah pekerjaan Pi; Pi menunggu, lalu membaca ulang.
  const waits = async (ms = 900) => {
    const before = model.requests.length
    await sleep(ms)
    assert.equal(model.requests.length, before, 'Pi menunggu')
  }
  const answer = async () => {
    await idle()
    const { content } = model.requests.at(-1).messages.findLast((m) => m.role === 'tool')
    return typeof content === 'string' ? content : content.map((b) => b.text ?? '').join('')
  }
  page = await pi({ action: 'open', url: `${host}/tikus` })
  assert.ok(!(await js(`return !!document.querySelector('.driver, .takeOver')`)), 'bilahnya hilang setelah Pi selesai')
  await send('browser {"action":"wait","text":"14"}')
  await until('tombol ambil alih', `return document.querySelector('.takeOver')`)
  await sleep(400)
  photo('browser-8-pi')
  const start = Date.now()
  await click('takeOver')
  await see('Kamu yang memegang browser')
  await waits()
  photo('browser-9-ambil-alih')
  await click('giveBack')
  assert.match(await answer(), /The user took over the browser while this action ran[^]*Page: Tikus/)
  assert.ok(Date.now() - start < 9000, 'tidak menunggu sampai tindakannya habis')
  // Nomor elemen dari sebelum pengambilalihan tidak dipakai lagi, dan kliknya tidak menyusul.
  await send('browser {"action":"wait","text":"3"}')
  await click('takeOver')
  await click('giveBack')
  await answer()
  await send('browser {"action":"handoff","text":"Masuk ke akunmu"}')
  await see('Masuk ke akunmu', '.driver')
  await sleep(300)
  photo('browser-10-minta-bantuan')
  await waits()
  // Dihentikan selagi menunggu: browser kembali bebas, dan Pi bisa bekerja lagi.
  await click('stop')
  await idle()
  await until('bilah hilang', `return !document.querySelector('.driver, .takeOver')`)
  assert.match((await pi({ action: 'click', x: 77, y: 33 })).text, /this action was NOT done[^]*Page: Tikus/)
  page = await pi({ action: 'read' })
  assert.ok(!page.text.includes('77,33'), 'klik lama tidak dijalankan')
  assert.match((await pi({ action: 'click', x: 77, y: 33 })).text, /click:77,33:true/)
  await send('browser {"action":"handoff","text":"Masuk ke akunmu"}')
  await click('giveBack')
  assert.match(await answer(), /The user finished and gave the browser back/)
  console.log('✓ ambil alih dan minta bantuan')

  // Dialihkan ke situs lain: isinya tidak dibaca tanpa izin.
  page = await pi({ action: 'open', url: host })
  const moved = await pi({ action: 'click', ref: ref(page, 'Situs lain') })
  assert.match(moved.text, /now at localhost:\d+, a different site/)
  assert.ok(!moved.text.includes('Saldo'))
  await send('browser {"action":"read"}')
  await see('Situs: localhost:')
  await click('Tolak')
  await idle()
  console.log('✓ situs lain tetap butuh izin')

  page = await pi({ action: 'open', url: host })
  const saved = /Downloaded to (.*Downloads[\\/]kopi\.zip)/.exec((await pi({ action: 'click', ref: ref(page, 'Unduh') })).text)?.[1]
  assert.ok(saved && existsSync(saved), `berkas terunduh: ${saved}`)

  // Menu dan pengaturan tidak tertutup halaman.
  await click('settings')
  await sleep(500)
  photo('browser-4-pengaturan')
  await js(`document.querySelector('#prefs').dispatchEvent(new Event('cancel', { cancelable: true }))`)
  await click('browserMore')
  await sleep(400)
  photo('browser-5-menu')
  await click('browserForget')
  await see('Login dan data situs dihapus.', '#notice')
  await click('theme')
  await sleep(600)
  photo('browser-6-terang')
  await click('closeBrowser')
  console.log('✓ unduhan, menu, dan data situs')
})
site.close()
process.exit()
