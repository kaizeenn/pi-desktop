/** Mode tanpa GPU: menyala setelah crash grafis (atau di NVIDIA), dan tidak menular ke program yang dijalankan Pi. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { config, home, idle, launch, model, project, quit, run, send, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'p', path: project }], mode: 'auto' }))
const data = join(home, '.local/share/dev.pigui.desktop')
const nvidia = existsSync('/proc/driver/nvidia') || ['/etc', '/usr/share'].some((dir) => existsSync(`${dir}/glvnd/egl_vendor.d`) && readdirSync(`${dir}/glvnd/egl_vendor.d`).some((f) => f.includes('nvidia')))

/** Lingkungan proses milik uji ini yang namanya atau perintahnya cocok. */
const environments = (match) =>
  readdirSync('/proc').flatMap((pid) => {
    try {
      const env = readFileSync(`/proc/${pid}/environ`, 'utf8')
      return /^\d+$/.test(pid) && env.includes(`HOME=${home}\0`) && match.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8')) ? [env] : []
    } catch {
      return []
    }
  })
const software = (env) => env.includes('LIBGL_ALWAYS_SOFTWARE=1\0') && /__EGL_VENDOR_LIBRARY_FILENAMES=[^\0]*mesa/.test(env)
const check = async (expected) => {
  await until('tampilan', `return !!document.querySelector('#msg')`)
  await until('model siap', `return document.querySelector('[data-do=models]')?.disabled === false`)
  const page = environments(/WebKitWebProcess/)
  const pi = environments(/^pi\0*$|--mode\0rpc/)
  assert.ok(page.length && pi.length, `tampilan ${page.length}, pi ${pi.length}`)
  assert.deepEqual(page.map(software), page.map(() => expected))
  assert.ok(page.every((env) => !/WEBKIT_DISABLE_(DMABUF|COMPOSITING)/.test(env)), 'penampung gambar WebKit tidak dimatikan')
  assert.ok(pi.every((env) => !env.includes('LIBGL_ALWAYS_SOFTWARE')), 'pi memakai lingkungan asli')
}
// View Transitions memaksa WebKit memakai penampung gambarnya; bila tidak ada, aplikasinya crash (WebKitGTK 2.52).
const site = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(`<title>Uji</title><p id=p>mulai</p><script>setTimeout(async () => {
    try { await document.startViewTransition(() => { document.body.style.background = 'red' }).finished; p.textContent = 'transisi selesai' } catch (e) { p.textContent = 'transisi ' + e.name }
  }, 500)</script>`)
})
await new Promise((ok) => site.listen(0, '127.0.0.1', ok))
const transition = async () => {
  for (const input of [{ action: 'open', url: `http://127.0.0.1:${site.address().port}/` }, { action: 'wait', text: '3' }]) {
    const before = model.requests.length
    await send('browser ' + JSON.stringify(input))
    for (let i = 0; i < 150 && model.requests.length < before + 2; i++) await sleep(100)
    await idle()
  }
  const { messages } = model.requests.at(-1)
  assert.match(JSON.stringify(messages[messages.findLastIndex((m) => m.role === 'tool')].content), /transisi selesai/)
}
const step = (name) => console.log(`✓ ${name}`)

await run(async () => {
  await check(nvidia)
  await transition()
  step(nvidia ? 'NVIDIA: langsung tanpa GPU' : 'GPU dipakai seperti biasa')
  for (const [log, expected] of [['/usr/bin/pi-desktop(+0x1)', nvidia], ['/usr/lib/libgallium-25.so(+0x1)', true]]) {
    await quit()
    await sleep(700)
    writeFileSync(join(data, 'app.log'), `\n=== Pi Desktop berhenti: sinyal 11\n${log}\n`)
    await launch()
    await check(expected)
  }
  await transition()
  step('crash grafis mematikan GPU, crash lain tidak')
  await quit()
  await sleep(700)
  await launch()
  await check(true)
  writeFileSync(join(data, 'tanpa-gpu'), '0.0.1')
  await quit()
  await sleep(700)
  await launch()
  await check(nvidia)
  step('bertahan di versi ini, dicoba lagi di versi berikutnya')
})
site.close()
