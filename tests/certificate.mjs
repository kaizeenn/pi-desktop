/** Situs dengan sertifikat buatan sendiri, seperti Proxmox di jaringan lokal. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { click, config, home, idle, js, model, launch, project, quit, run, screen, see, send, shot, sleep, type, until } from './harness.mjs'

const ENTER = '\uE007'
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto', prefs: { brief: false } }))

const folder = mkdtempSync(join(tmpdir(), 'pi-sertifikat-'))
const make = (name) => {
  const [key, cert, conf] = ['key', 'pem', 'cnf'].map((end) => join(folder, `${name}.${end}`))
  writeFileSync(conf, `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=${name}\n[ext]\nsubjectAltName=DNS:${name}\n`)
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-config', conf, '-keyout', key, '-out', cert], { stdio: 'ignore' })
  return { key: readFileSync(key), cert: readFileSync(cert) }
}
const [first, second] = [make('pve'), make('nas')]
const seen = []
const serve = async (pair) => {
  const server = createServer(pair, (req, res) => {
    seen.push(req.url)
    res.writeHead(200, { 'content-type': 'text/html', connection: 'close' })
    // Konsol Proxmox memakai WebSocket ke alamat yang sama.
    res.end(`<!doctype html><title>Panel</title><body style="background:#fff;font:20px sans-serif"><h1>Panel server</h1><script>
      const s = new WebSocket('wss://' + location.host + '/konsol'); s.onopen = () => (document.title = 'Konsol tersambung'); s.onerror = () => (document.title = 'Konsol gagal')</script>`)
  })
  server.on('upgrade', (req, socket) => {
    const key = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.on('error', () => {})
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
  })
  server.on('tlsClientError', () => {})
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  return { server, host: `127.0.0.1:${server.address().port}` }
}
const [a, b, c] = [await serve(first), await serve(second), await serve(first)]
let passed = -1
const go = async (text) => { await type('#address', text + ENTER); await sleep(300) }
const names = () => ({ [a.host]: 'pertama', [b.host]: 'sertifikat lain', [c.host]: 'port lain' })
const warned = (site) => until(`peringatan untuk ${names()[site]} (sudah lolos: ${++passed})`, `return document.querySelector('.certificate > code')?.innerText === arguments[0]`, site)
const opened = () => until('halaman dan konsolnya terbuka', `return !document.querySelector('.certificate') && document.querySelector('.viewTab.active').innerText.includes('Konsol tersambung')`)
const text = () => js(`return document.querySelector('.certificate').innerText`)
const photo = (name) => process.argv[2] && screen(join(process.argv[2], `${name}.png`))
const ready = async () => { await see('Selamat'); await until('siap', `return !document.querySelector('[data-do=models]').disabled`) }
const pi = async (input) => {
  const before = model.requests.length
  await send(`browser ${JSON.stringify(input)}`)
  for (let i = 0; i < 300 && model.requests.length < before + 2; i++) await sleep(60)
  await idle()
  const { content } = model.requests.at(-1).messages.findLast((m) => m.role === 'tool')
  return typeof content === 'string' ? content : content.map((x) => x.text ?? '').join('')
}

await run(async () => {
  await ready()
  await click('browser')
  await go('https://' + a.host); await warned(a.host)
  assert.match(await text(), /tidak dikenal[^]*Proxmox, router, atau NAS/)
  assert.equal(seen.length, 0, 'halamannya belum diminta')
  await shot('peringatan')
  await js(`document.querySelector('.certificate summary').click()`)
  assert.ok((await text()).includes(new X509Certificate(first.cert).fingerprint256), 'sidik jarinya sama')
  await shot('rincian')
  await click('certificateBack'); await until('ditinggalkan', `return !document.querySelector('.certificate') && document.querySelector('#address').value === ''`)
  console.log('✓ ditahan, dengan alasan dan sidik jarinya')

  await go(`https://${a.host}/#masuk`); await warned(a.host)
  await click('certificateAllow'); await opened()
  assert.ok(await js(`return !!document.querySelector('.browserBar .excepted')`), 'tandanya terlihat')
  await sleep(700); photo('terbuka')
  // Sertifikat lain tetap ditahan, juga di alamat yang sama. Port lain dengan sertifikat yang sama berarti server yang sama.
  await go('https://' + b.host); await warned(b.host)
  await click('certificateBack'); await sleep(500)
  await go('https://' + c.host); await until('port lain terbuka', `return document.querySelector('#address').value.includes(arguments[0])`, c.host); await opened()
  console.log('✓ tetap buka, juga WebSocket; sertifikat lain tetap ditahan')

  // Sertifikatnya diganti: ditanya lagi.
  a.server.setSecureContext(second); a.server.closeAllConnections()
  await go('https://' + a.host); await warned(a.host)
  assert.match(await text(), /berubah[^]*berbeda dari yang dulu/)
  assert.ok(await js(`return !!document.querySelector('.certificate.risky')`)); await shot('berubah')
  a.server.setSecureContext(first); a.server.closeAllConnections()
  await click('browserReload'); await opened()
  console.log('✓ sertifikat yang berubah ditanyakan lagi')

  // Pi, juga di mode otomatis, tidak bisa mengizinkannya.
  const answer = await pi({ action: 'open', url: `https://${b.host}/`, newTab: true })
  assert.match(answer, /not opened: its certificate is not trusted[^]*only they can allow it/, answer)
  assert.match(await pi({ action: 'click', x: 50, y: 50 }), /not trusted/)
  await warned(b.host)
  await click('certificateAllow'); await opened()
  assert.match(await pi({ action: 'read' }), /Panel server/)
  console.log('✓ hanya pengguna yang bisa mengizinkan')

  await quit(); await launch(); await until('terbuka lagi', `return document.querySelector('[data-do=browser]')`); await sleep(800)
  if (!(await js(`return !!document.querySelector('#browser')`))) await click('browser')
  await go('https://' + a.host); await opened()
  await click('browserMore'); await click('certificateRevoke'); await warned(a.host)
  assert.ok(!Object.keys(JSON.parse(readFileSync(certificates(), 'utf8'))).some((x) => x === a.host || x === c.host))
  assert.match(await text(), /tidak dikenal/)
  console.log('✓ izinnya diingat, dan bisa dicabut')
})
function certificates() {
  const base = [join(home, '.local/share/dev.pigui.desktop'), join(home, 'AppData/Local/dev.pigui.desktop'), config, join(home, 'AppData/Roaming/dev.pigui.desktop')]
  const path = base.map((x) => join(x, 'browser/certificates.json')).find(existsSync)
  assert.ok(path, 'izin tersimpan')
  return path
}
process.exit()
