/** Hemat token: aturan untuk pi, pilihan browser, dan isi halaman yang tidak dikirim berulang. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { click, config, home, idle, js, model, press, project, run, see, send, shot, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto' }))
const items = Array.from({ length: 150 }, (_, i) => `<li>Barang nomor ${i + 1} dengan keterangan yang cukup panjang</li>`).join('')
const site = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(`<!doctype html><title>Daftar</title><h1>Daftar barang</h1><button onclick="jumlah.textContent = 'Isi keranjang: ' + ++n; baru.innerHTML = '<button onclick=&quot;document.title = 1&quot;>Bayar</button>'">Tambah</button>
    <button id="hapus" onclick="this.remove()">Hapus</button><p id="jumlah">Isi keranjang: 0</p><div id="baru"></div><ul>${items}</ul><script>let n = 0</script>`)
})
await new Promise((ready) => site.listen(0, '127.0.0.1', ready))
const url = `http://127.0.0.1:${site.address().port}/`
const pi = async (input) => {
  const before = model.requests.length
  await send(`browser ${JSON.stringify(input)}`)
  for (let i = 0; i < 300 && model.requests.length < before + 2; i++) await sleep(60)
  await idle()
  const { content } = model.requests.at(-1).messages.findLast((m) => m.role === 'tool')
  return typeof content === 'string' ? content : content.map((x) => x.text ?? '').join('')
}
const ref = (text, name) => +new RegExp(`\\[(\\d+)\\] button "${name}"`).exec(text)[1]
/** Petunjuk dan tool yang diterima model di permintaan terakhir. */
const last = () => {
  const { messages, tools } = model.requests.at(-1)
  return { rules: messages.filter((m) => /system|developer/.test(m.role)).map((m) => JSON.stringify(m.content)).join('\n'), tools: tools.map((x) => x.function.name) }
}
const pick = async (action) => { await press('\uE009', ','); await click('page:0'); await (action.startsWith('bool') ? click(action) : js(`const e = document.querySelector('select[data-name=piBrowser]'); e.value = arguments[0]; e.dispatchEvent(new Event('change', { bubbles: true }))`, ['need', 'ask', 'off'].indexOf(action.split(':')[1])))
  await sleep(400); await click('dismissPrefs') }

await run(async () => {
  await see('Selamat'); await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await send('halo'); await idle()
  let now = last()
  assert.match(now.rules, /Do what the user asked, then stop/); assert.ok(now.tools.includes('browser'))
  assert.match(JSON.stringify(model.requests.at(-1).tools), /Use it only when the user asks to open/)
  console.log('✓ aturan hemat sampai ke model')

  const first = await pi({ action: 'open', url })
  assert.match(first, /# Daftar barang[^]*Barang nomor 90/)
  const [add, remove] = [ref(first, 'Tambah'), ref(first, 'Hapus')]
  const second = await pi({ action: 'click', ref: add })
  assert.match(second, /Only what changed[^]*- Isi keranjang: 0\n\+ \[3\] button "Bayar"\n\+ Isi keranjang: 1|Only what changed[^]*- Isi keranjang: 0\n\+ Isi keranjang: 1\n\+ \[3\] button "Bayar"/, second)
  assert.ok(!second.includes('Barang nomor') && second.length < first.length / 10, `${first.length} → ${second.length}`)
  assert.match(await pi({ action: 'scroll', text: 'down' }), /Nothing in the page text changed/)
  // Nomor lama tetap menunjuk elemen yang sama, dan yang sudah hilang tidak diklik.
  assert.match(await pi({ action: 'click', ref: add }), /\+ Isi keranjang: 2/)
  assert.match(await pi({ action: 'click', ref: remove }), /- .*"Hapus"\n\+ \[1\] button "Tambah"/)
  assert.match(await pi({ action: 'click', ref: remove }), /is gone/)
  const found = await pi({ action: 'read', text: 'nomor 77 ' })
  assert.match(found, /nomor 75 [^]*nomor 77 [^]*nomor 79 /); assert.ok(!found.includes('nomor 80 ') && found.length < 900, found)
  assert.match(await pi({ action: 'read' }), /# Daftar barang[^]*Barang nomor 90/, 'read tetap memberi seluruhnya')
  console.log(`✓ sesudah tindakan hanya yang berubah: ${first.length} → ${second.length} huruf`)

  await press('\uE009', ','); await click('page:0'); await shot('pengaturan'); await click('dismissPrefs')
  await pick('piBrowser:ask'); await send('halo'); await idle()
  assert.match(last().rules, /only when the user explicitly asks for the browser/)
  await pick('piBrowser:off'); await send('halo'); await idle()
  now = last(); assert.ok(!now.tools.includes('browser') && now.tools.includes('bash'), String(now.tools))
  await pick('piBrowser:need'); await send('halo'); await idle(); now = last()
  assert.ok(now.tools.includes('browser')); assert.ok(!now.rules.includes('only when the user explicitly asks'), 'aturan lama tidak tertinggal')
  await pick('bool:thrifty')
  assert.equal(JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8')).prefs.thrifty, false)
  await click('new'); await see('Selamat'); await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await send('halo'); await idle()
  assert.ok(!last().rules.includes('Do what the user asked, then stop'))
  console.log('✓ pilihan di Pengaturan langsung berlaku')
})
site.close(); process.exit()
