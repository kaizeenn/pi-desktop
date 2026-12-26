/** Aplikasi bertahan saat halaman atau tampilannya mati, dan mencatat bila ia sendiri berhenti mendadak. */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { config, home, idle, model, project, relaunch, run, see, send, shot, sleep, type, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'p', path: project }], mode: 'auto' }))
const site = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(`<title>Uji</title><button onclick="kotak.requestFullscreen()">Penuh</button><div id=kotak style="background:#123;color:#fff"><p id=u></p></div>
<script>setInterval(() => (u.textContent = 'lebar ' + innerWidth + (document.fullscreenElement ? ' penuh' : ' biasa')), 100)</script>`)
})
await new Promise((ok) => site.listen(0, '127.0.0.1', ok))
const url = `http://127.0.0.1:${site.address().port}/`

/** Proses milik uji ini saja, dikenali dari HOME sementaranya. */
const processes = (name) =>
  readdirSync('/proc').filter((pid) => {
    try {
      return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === name && readFileSync(`/proc/${pid}/environ`, 'utf8').includes(`HOME=${home}\0`)
    } catch {
      return false
    }
  }).map(Number).sort((a, b) => a - b)
const pi = async (input) => {
  const before = model.requests.length
  await send('browser ' + JSON.stringify(input))
  for (let i = 0; i < 150 && model.requests.length < before + 2; i++) await sleep(100)
  await idle()
  const { messages } = model.requests.at(-1)
  return JSON.stringify(messages[messages.findLastIndex((m) => m.role === 'tool')].content)
}
const ready = () => until('model siap', `return document.querySelector('[data-do=models]')?.disabled === false`)
const step = (name) => console.log(`✓ ${name}`)

await run(async () => {
  await see('Selamat')
  await ready()
  const [ui] = processes('WebKitWebProces')
  await pi({ action: 'open', url })
  const narrow = +(await pi({ action: 'wait', text: '1' })).match(/lebar (\d+) biasa/)[1]
  await pi({ action: 'click', ref: 1 })
  const full = await pi({ action: 'wait', text: '1' })
  const wide = +full.match(/lebar (\d+) penuh/)?.[1]
  assert.ok(wide > narrow * 1.5, `${narrow} → ${full}`)
  await pi({ action: 'press', text: 'Escape' })
  assert.match(await pi({ action: 'wait', text: '1' }), new RegExp(`lebar ${narrow} biasa`))
  step('layar penuh memakai seluruh jendela lalu kembali ke panel')

  await pi({ action: 'click', ref: 1 })
  const page = processes('WebKitWebProces').filter((pid) => pid !== ui)
  assert.equal(page.length, 1)
  process.kill(page[0], 'SIGKILL')
  await see('Halaman berhenti mendadak')
  assert.match(await pi({ action: 'open', url }), new RegExp(`lebar ${narrow} biasa|Penuh`))
  assert.match(await pi({ action: 'wait', text: '1' }), new RegExp(`lebar ${narrow} biasa`))
  step('halaman mati saat layar penuh: aplikasi tetap jalan')

  await type('#msg', 'draf penting')
  await sleep(600)
  const [app] = processes('pi-desktop')
  process.kill(ui, 'SIGKILL')
  // Sesi WebDriver ikut hilang bersama tampilannya, jadi hasilnya dilihat dari prosesnya.
  for (let i = 0; i < 100 && !processes('WebKitWebProces').some((pid) => pid !== ui && !page.includes(pid)); i++) await sleep(100)
  await sleep(2500)
  assert.deepEqual(processes('pi-desktop'), [app])
  const fresh = processes('WebKitWebProces')
  assert.equal(fresh.length, 1, `tampilan baru, halaman lama ditutup: ${fresh}`)
  step('tampilan mati: dimuat ulang sendiri')

  process.kill(app, 'SIGSEGV')
  for (let i = 0; i < 50 && processes('pi-desktop').length; i++) await sleep(100)
  await relaunch()
  await see('Pi Desktop sebelumnya berhenti mendadak')
  await until('draf masih ada', `return document.querySelector('#msg').value === 'draf penting'`)
  await shot('crash-1-catatan')
  const log = readFileSync(join(home, '.local/share/dev.pigui.desktop/crash.log'), 'utf8')
  assert.match(log, /=== Pi Desktop berhenti: sinyal 11\n(.*\n){3}/)
  step('aplikasi mati: dicatat, diberi tahu, dan draf kembali')
})
site.close()
