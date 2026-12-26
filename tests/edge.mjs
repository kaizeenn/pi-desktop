/** Pengganti WebDriver di Windows: bagian yang dipakai harness.mjs, langsung lewat DevTools Protocol milik WebView2. */
import { execFileSync, spawn } from 'node:child_process'

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
let app, socket, port, start
let next = 0
const waiting = new Map()

export function drive(binary, env, debugPort) {
  port = debugPort
  // Lewat kebijakan, karena variabel lingkungannya diabaikan untuk proses admin. Butuh hak admin.
  execFileSync('reg', ['add', 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments', '/v', 'pi-desktop.exe', '/d', `--remote-debugging-port=${port}`, '/f'], { stdio: 'ignore' })
  start = () => spawn(binary, [], { env, stdio: 'ignore' })
  return { kill: () => app && kill(true) }
}
const kill = (force) => {
  try { execFileSync('taskkill', ['/PID', String(app.pid), ...(force ? ['/T', '/F'] : [])], { stdio: 'ignore' }) } catch {}
}
export const pid = () => app.pid

function cdp(method, params = {}) {
  const id = ++next
  return new Promise((done, fail) => {
    const timer = setTimeout(() => (waiting.delete(id), fail(new Error(`${method} tidak dijawab`))), 20000)
    waiting.set(id, (reply) => (clearTimeout(timer), waiting.delete(id), reply.error ? fail(new Error(`${method}: ${reply.error.message}`)) : done(reply.result)))
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function connect() {
  app = start()
  for (const end = Date.now() + 40000; Date.now() < end; await sleep(200)) {
    const pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => [])
    const page = pages.find((p) => p.type === 'page' && /tauri\.localhost/.test(p.url))
    if (!page) continue
    socket = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)))
    socket.onmessage = ({ data }) => { const reply = JSON.parse(data); waiting.get(reply.id)?.(reply) }
    return
  }
  throw new Error(`Aplikasi tidak terbuka (kode ${app.exitCode})`)
}

/** Windows Server mematikan animasi sistem, dan aplikasi menghormatinya. Di komputer biasa animasinya hidup. */
export const motion = async () => {
  console.log('animasi sistem dimatikan:', await evaluate(`return matchMedia('(prefers-reduced-motion: reduce)').matches`))
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
}

async function evaluate(script, args = []) {
  const real = args.map((a) => (a?.[ELEMENT] ? `window.__wd[${a[ELEMENT]}]` : JSON.stringify(a ?? null)))
  const { result, exceptionDetails } = await cdp('Runtime.evaluate', {
    expression: `(async function () { ${script}\n}).apply(null, [${real}]).then((v) => v instanceof Element ? { '${ELEMENT}': String((window.__wd ??= []).push(v) - 1) } : v ?? null)`,
    awaitPromise: true, returnByValue: true, userGesture: true
  })
  if (exceptionDetails) throw new Error(`javascript error: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
  return result.value ?? null
}

// ---------- papan ketik dan mouse ----------
const KEYS = {
  '\uE003': ['Backspace', 8], '\uE004': ['Tab', 9], '\uE006': ['Enter', 13], '\uE007': ['Enter', 13], '\uE00C': ['Escape', 27], '\uE00D': [' ', 32], '\uE010': ['End', 35], '\uE011': ['Home', 36],
  '\uE012': ['ArrowLeft', 37], '\uE013': ['ArrowUp', 38], '\uE014': ['ArrowRight', 39], '\uE015': ['ArrowDown', 40], '\uE017': ['Delete', 46], '\uE035': ['F5', 116]
}
const HELD = { '\uE008': ['Shift', 16, 8], '\uE009': ['Control', 17, 2], '\uE00A': ['Alt', 18, 1], '\uE03D': ['Meta', 91, 4] }
const PUNCTUATION = { ',': ['Comma', 188], '.': ['Period', 190], '/': ['Slash', 191], '\\': ['Backslash', 220], '`': ['Backquote', 192], '-': ['Minus', 189], '=': ['Equal', 187] }
let modifiers = 0
async function key(type, raw) {
  const value = (modifiers & 8 && /^[a-z]$/.test(raw) ? raw.toUpperCase() : [...raw][0])
  if (HELD[value]) {
    const [name, code, bit] = HELD[value]
    modifiers = type === 'keyDown' ? modifiers | bit : modifiers & ~bit
    return cdp('Input.dispatchKeyEvent', { type: type === 'keyDown' ? 'rawKeyDown' : 'keyUp', key: name, code: `${name}Left`, windowsVirtualKeyCode: code, modifiers })
  }
  let [name, code] = KEYS[value] ?? [value, 0]
  let place = name
  if (!KEYS[value]) {
    if (/[a-z]/i.test(value)) [place, code] = [`Key${value.toUpperCase()}`, value.toUpperCase().charCodeAt(0)]
    else if (/\d/.test(value)) [place, code] = [`Digit${value}`, value.charCodeAt(0)]
    else [place, code] = PUNCTUATION[value] ?? ['', 0]
  }
  const text = name === 'Enter' ? '\r' : name.length === 1 && !(modifiers & 7) ? name : undefined
  return cdp('Input.dispatchKeyEvent', { type: type === 'keyUp' ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown', key: name, code: place, windowsVirtualKeyCode: code, modifiers, ...(text && type !== 'keyUp' ? { text } : {}) })
}
async function typed(text) {
  // Satu per satu seperti orang mengetik; editor menutup tag dan kurung saat hurufnya datang sendiri-sendiri. Ctrl dan sejenisnya tertahan sampai disebut lagi atau selesai.
  const held = new Set()
  for (const part of text.split(/([\uE000-\uF8FF\n])/).filter(Boolean)) {
    if (HELD[part]) {
      await key(held.has(part) ? 'keyUp' : 'keyDown', part)
      if (!held.delete(part)) held.add(part)
    } else if (/^[\uE000-\uF8FF\n]$/.test(part) || held.size) {
      for (const one of part) for (const type of ['keyDown', 'keyUp']) await key(type, one === '\n' ? '\uE007' : one)
    } else for (const one of part) await cdp('Input.insertText', { text: one })
  }
  for (const value of held) await key('keyUp', value)
}
const mouse = { x: 0, y: 0, down: 0 }
async function act({ type, id, actions }) {
  if (type === 'key') for (const a of actions) await key(a.type, a.value)
  if (type !== 'pointer') return
  for (const a of actions) {
    if (a.type === 'pause') await sleep(a.duration ?? 0)
    else if (a.type === 'pointerMove') {
      const steps = a.duration ? 6 : 1
      const [x, y] = [mouse.x, mouse.y]
      for (let i = 1; i <= steps; i++) {
        ;[mouse.x, mouse.y] = [x + ((a.x - x) * i) / steps, y + ((a.y - y) * i) / steps]
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mouse.x, y: mouse.y, button: mouse.down ? 'left' : 'none', buttons: mouse.down, modifiers })
        await sleep((a.duration ?? 0) / steps)
      }
    } else {
      const button = ['left', 'middle', 'right'][a.button ?? 0]
      mouse.down = a.type === 'pointerDown' ? [1, 4, 2][a.button ?? 0] : 0
      await cdp('Input.dispatchMouseEvent', { type: a.type === 'pointerDown' ? 'mousePressed' : 'mouseReleased', x: mouse.x, y: mouse.y, button, buttons: mouse.down, clickCount: 1, modifiers })
    }
  }
}

const shell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'pipe' }).toString()
export async function wd(method, url, body) {
  if (url === '/session') return connect().then(() => ({ sessionId: 'edge' }))
  const what = url.replace(/^\/session\/[^/]+/, '')
  if (method === 'DELETE') {
    const pis = JSON.parse(shell(`ConvertTo-Json @(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${app.pid}' | % ProcessId)`))
    kill(false)
    for (let i = 0; i < 60 && app.exitCode === null; i++) await sleep(100)
    if (app.exitCode === null) throw new Error('Aplikasi tidak mau ditutup')
    const left = pis.filter((pid) => { try { return process.kill(pid, 0) } catch { return false } })
    if (left.length) { await sleep(3000); const rest = shell(`Get-Process -Id ${left} -ErrorAction SilentlyContinue | % { $_.Name + ' ' + $_.Id }; exit 0`).trim(); if (rest) throw new Error(`Masih berjalan setelah aplikasi ditutup: ${rest}`) }
    return
  }
  if (what === '/execute/sync') {
    const value = await evaluate(body.script, body.args)
    // WebDriver sungguhan memberi tampilan waktu untuk menyusul; di sini jawabannya terlalu cepat.
    await sleep(40)
    return value
  }
  if (what === '/actions') {
    for (const source of body.actions) await act(source)
    await sleep(40)
    return
  }
  if (what === '/screenshot') return (await cdp('Page.captureScreenshot', { format: 'png' })).data
  if (what === '/window/rect') {
    return void shell(`Add-Type 'using System; using System.Runtime.InteropServices; public class W { [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f); }'; [W]::SetWindowPos((Get-Process -Id ${app.pid}).MainWindowHandle, [IntPtr]::Zero, 0, 0, ${body.width}, ${body.height}, 4)`)
  }
  const element = /^\/element\/(\d+)\/value$/.exec(what)
  if (element) {
    await evaluate(`const el = window.__wd[${element[1]}]; if (document.activeElement === el) return; el.focus(); if (el.selectionStart === el.selectionEnd && el.setSelectionRange && /^(text|search|url|tel|password|textarea)$/.test(el.type)) el.setSelectionRange(el.value.length, el.value.length)`)
    await typed(body.text)
    return sleep(40)
  }
  throw new Error(`Belum didukung di Windows: ${method} ${what}`)
}
export const screen = (file) =>
  shell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; [Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${file.replaceAll("'", "''")}')`)
