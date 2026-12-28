/** Menjalankan aplikasi asli lewat WebKitWebDriver (di Windows lewat edge.mjs), dengan HOME sementara, pi asli, dan model tiruan. */
import { createServer } from 'node:net'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as edge from './edge.mjs'
import { startFakeModel } from './fake-model.mjs'

export const root = resolve(import.meta.dirname, '..')
const binary = process.env.PI_DESKTOP_BIN ?? join(root, 'src-tauri/target/debug/pi-desktop')
export const windows = process.platform === 'win32'
const slashed = (path) => (windows ? path.replaceAll('\\', '/') : path)
const shots = process.argv[2] && resolve(process.argv[2])
export const home = slashed(realpathSync.native(mkdtempSync(join(tmpdir(), 'pi-gui-e2e-'))))
export const project = slashed(join(home, 'proyek-satu'))
export const second = slashed(join(home, 'proyek-dua'))
export const config = join(home, windows ? 'AppData/Roaming' : '.config', 'dev.pigui.desktop')
mkdirSync(project)
mkdirSync(second)
if (shots) mkdirSync(shots, { recursive: true })
// PI_BIN: folder berisi pi versi lain, untuk menguji kecocokan dengan versi lama.
const path = `${process.env.PI_BIN ?? join(root, 'node_modules/.bin')}${windows ? ';' : ':'}${process.env.PATH}`
for (const file of ['.bash_profile', '.bashrc']) writeFileSync(join(home, file), `export PATH="${path}"\n`)
mkdirSync(config, { recursive: true })
if (windows) mkdirSync(join(home, 'AppData/Local'))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ recents: [project, second] }))

// Lingkungan minimal, supaya kredensial di mesin ini tidak ikut terpakai.
const keep = ['DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'LANG', 'HTTPS_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS']
const clean = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
export const model = await startFakeModel()
// Diminta dari sistem, supaya tes yang jalan bersamaan tidak berebut.
const PORT = await new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
const drive = () => windows ? edge.drive(binary, { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData/Roaming'), LOCALAPPDATA: join(home, 'AppData/Local'), PATH: path, PI_OFFLINE: '1' }, PORT) : spawn('WebKitWebDriver', [`--port=${PORT}`], {
  env: { ...clean, HOME: home, USER: 'michael', PATH: path, SHELL: '/bin/bash', PI_OFFLINE: '1', TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' },
  stdio: 'ignore'
})
let driver = drive()

export const wd = async (method, url, body) => {
  if (windows) return edge.wd(method, url, body)
  const res = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) })
  const { value } = await res.json()
  if (value?.error) throw new Error(`${value.error}: ${value.message}`)
  return value
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export let session
export const launch = async () => {
  for (let i = 0; ; i++) {
    try {
      const value = await wd('POST', '/session', {
        capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary, args: [] } } }
      })
      session = `/session/${value.sessionId}`
      return
    } catch (e) {
      if (windows || i > 20) throw e
      await sleep(200)
    }
  }
}
/** Buka lagi setelah aplikasinya mati mendadak; driver yang lama masih memegang sesinya. */
export const relaunch = async () => {
  driver.kill('SIGKILL')
  await sleep(300)
  driver = drive()
  await launch()
}
export const js = (script, ...args) => wd('POST', `${session}/execute/sync`, { script, args })
export const until = async (what, script, ...args) => {
  const end = Date.now() + 15000
  while (Date.now() < end) {
    const value = await js(script, ...args)
    if (value) return value
    await sleep(60)
  }
  await shot('gagal')
  throw new Error(`Tidak terjadi: ${what}\n${await js('return document.body.innerText')}\n${await js('return document.querySelector("#modal")?.innerText')}`)
}
export const see = (text, where = '#app, dialog[open], #notice') =>
  until(`teks "${text}"`, `return [...document.querySelectorAll(arguments[1])].some((e) => e.innerText.includes(arguments[0]))`, text, where)
/** Klik tombol lewat `data-do`, teks, atau label; yang berada di dialog paling atas didahulukan. */
export const click = (name, within = '') =>
  until(
    `tombol "${name}"`,
    `const scope = arguments[1] || (document.querySelector('#float')?.matches(':popover-open') ? '#float' : document.querySelector('#modal[open]') ? '#modal' : document.querySelector('#prefs[open]') ? '#prefs' : '#app');
     const b = [...document.querySelectorAll(scope + ' button')].find((e) => !e.disabled && e.checkVisibility({ visibilityProperty: true }) && [e.dataset.do, e.innerText.trim(), e.getAttribute('aria-label')].includes(arguments[0]));
     if (!b) return false; b.click(); return true`,
    name,
    within
  )
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'
export const type = async (selector, text) => {
  const el = await until(`kolom ${selector}`, `return [...document.querySelectorAll(arguments[0])].find((e) => !e.disabled && e.checkVisibility())`, selector)
  await wd('POST', `${session}/element/${el[ELEMENT]}/value`, { text })
}
/** Tekan tombol bersamaan, misalnya `press('\uE009', 'n')` untuk Ctrl+N. */
export const press = (...keys) =>
  wd('POST', `${session}/actions`, {
    actions: [{ type: 'key', id: 'papan', actions: [...keys.map((value) => ({ type: 'keyDown', value })), ...keys.reverse().map((value) => ({ type: 'keyUp', value }))] }]
  })
/** Tarik elemen dengan mouse ke titik di dalam `#panes` (0–1 dari lebarnya). `hold` dijalankan sebelum dilepas. */
export const drag = async (find, part, hold) => {
  const [from, to] = await js(`const a = (${find})?.getBoundingClientRect(), b = document.querySelector('#panes').getBoundingClientRect();
    return [[a.x + a.width / 2, a.y + a.height / 2], [b.x + b.width * arguments[0], b.y + b.height / 2]].map((p) => p.map(Math.round))`, part)
  const act = (...actions) => wd('POST', `${session}/actions`, { actions: [{ type: 'pointer', id: 'tikus', parameters: { pointerType: 'mouse' }, actions }] })
  const move = ([x, y], duration = 0) => ({ type: 'pointerMove', x, y, duration, origin: 'viewport' })
  await act(move(from), { type: 'pointerDown', button: 0 }, move([from[0] + 12, from[1] + 12], 40), move(to, 120))
  await hold?.()
  await act({ type: 'pointerUp', button: 0 })
}
export const choose = (name, label) =>
  until(
    `pilihan "${label}"`,
    `const el = document.querySelector('select[data-name="' + arguments[0] + '"]'); const i = el && [...el.options].findIndex((o) => o.text.includes(arguments[1]));
     if (!el || i < 0) return false; el.value = String(i); el.dispatchEvent(new Event('change', { bubbles: true })); return true`,
    name,
    label
  )
export const send = (text) => type('#msg', `${text}\uE007`)
export const idle = () => until('pi selesai', `return !!document.querySelector('[data-do=send]') && !document.querySelector('.tab.active .spinner, .tab.active .dot, #thread .loading')`)
export const resize = async (width, height) => {
  await wd('POST', `${session}/window/rect`, { width, height })
  await sleep(450)
}
export async function shot(name) {
  if (!shots) return
  await sleep(350)
  writeFileSync(join(shots, `${name}.png`), Buffer.from(await wd('GET', `${session}/screenshot`), 'base64'))
}
/** Foto seluruh layar, termasuk halaman browser bawaan yang tidak ikut di `shot`. */
export const screen = (file) => (windows ? edge.screen(file) : execFileSync('import', ['-window', 'root', file]))
export const motion = () => windows && edge.motion()
export const quit = () => wd('DELETE', session)

/** Jalankan skenario lalu bersihkan semuanya, berhasil atau tidak. */
export async function run(scenario) {
  try {
    await launch()
    await scenario()
    await quit()
    console.log('Semua lolos')
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    driver.kill()
    model.close()
    await sleep(500)
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
