/** Terminal di bawah ruang kerja: shell asli, diketik lewat papan ketik. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, js, model, press, project, run, see, shot, sleep, type, until, windows } from './harness.mjs'

const [CTRL, SHIFT, ENTER, ESC, UP, DOWN] = ['\uE009', '\uE008', '\uE007', '\uE00C', '\uE013', '\uE015']
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(
  join(home, '.pi/agent/models.json'),
  JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } })
)
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }] }))
mkdirSync(join(project, 'dalam'))
writeFileSync(join(project, 'panjang.txt'), Array.from({ length: 300 }, (_, i) => `baris-${i + 1}`).join('\n'))

/** Isi layar terminal; spasi keras dari xterm disamakan dengan spasi biasa. */
const SCREEN = `[...document.querySelectorAll('#terminal .xterm-rows > div')].map((e) => e.textContent.replace(/\\u00a0/g, ' ').trimEnd()).join('\\n')`
const screen = () => js(`return ${SCREEN}`)
const shows = (text) => until(`terminal menampilkan "${text}"`, `return ${SCREEN}.includes(arguments[0])`, text)
const gone = (text) => until(`terminal tidak lagi menampilkan "${text}"`, `return !${SCREEN}.includes(arguments[0])`, text)
const keys = (text) => type('#terminal textarea', text)
const count = () => js(`return document.querySelectorAll('.termList > div').length`)
const focused = () => js(`return !!document.activeElement.closest('#terminal')`)

await run(async () => {
  await see('Selamat')
  await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await press(CTRL, '`')
  await until('terminal terbuka', `return document.querySelector('#terminal textarea')`)
  assert.ok(await focused(), 'langsung siap diketik')

  if (windows) await until('PowerShell siap', `return /PS .*>/.test(${SCREEN})`)
  await keys(`cd dalam${windows ? ';' : ' &&'} echo "[$(pwd)] $((40+2)) é✓"${ENTER}`)
  await shows(windows ? '\\proyek-satu\\dalam] 42 é✓' : '/proyek-satu/dalam] 42 é✓')
  await keys(`echo "masih di $(${windows ? 'Split-Path -Leaf $pwd' : 'basename $PWD'})"${ENTER}`)
  await shows('masih di dalam')
  // Program di komputer pengguna tidak boleh memakai pustaka bawaan AppImage.
  if (!windows) {
    await keys(`echo "pustaka=[$LD_LIBRARY_PATH$APPDIR$GIO_MODULE_DIR] $TERM"${ENTER}`)
    await shows('pustaka=[] xterm-256color')
  }
  await keys(windows ? `echo "\`e[31mmerah\`e[0m"${ENTER}` : `printf '\\e[31mmerah\\e[0m \\e[1;32mhijau\\e[0m \\e[44mlatar\\e[0m\\n'${ENTER}`)
  await until('teks berwarna', `return [...document.querySelectorAll('.xterm-rows .xterm-fg-1')].some((e) => e.textContent.includes('merah'))`)
  await shot('terminal-1')
  console.log('✓ shell asli, folder bertahan, dan warna')

  // Ctrl+C, dan tombol aplikasi yang menjadi milik shell selama fokusnya di terminal.
  await keys(`sleep 60${ENTER}`)
  await sleep(300)
  await press(CTRL, 'c')
  if (windows) await sleep(800) // ketikan yang datang bersamaan dengan Ctrl+C dibuang Windows
  await keys(`echo lanjut-$((1+1))${ENTER}`)
  await shows('lanjut-2')
  await keys('echo salah')
  await press(CTRL, 'w')
  await keys(`benar${ENTER}`)
  await until('Ctrl+W menghapus satu kata', `return ${SCREEN}.split('\\n').includes('benar')`)
  assert.equal(await js(`return document.querySelectorAll('.tab').length`), 1)
  await keys(`clear; ${windows ? 'while (1) { "banjir" }' : 'yes banjir'}${ENTER}`)
  await sleep(1500)
  await press(CTRL, 'c')
  if (windows) await sleep(800) // ketikan yang datang bersamaan dengan Ctrl+C dibuang Windows
  await keys(`clear; echo surut-$((2+3))${ENTER}`)
  await shows('surut-5')
  await gone('banjir')
  console.log('✓ Ctrl+C, Ctrl+W, dan keluaran deras')

  // Program satu layar penuh, ditutup dengan Esc tanpa menutup panel.
  if (!windows) {
    await keys(`clear; cd ..; less panjang.txt${ENTER}`)
    await shows('baris-3')
    await keys('G')
    await shows('baris-300')
    await keys('q')
    await gone('baris-300')
  }
  const vi = ['vi', 'vim'].find((name) => existsSync(`/usr/bin/${name}`))
  if (vi) {
    await keys(`${vi} baru.txt${ENTER}`)
    await shows('~')
    await keys('isalam dari vi')
    await press(ESC)
    await keys(`:wq${ENTER}`)
    await sleep(500)
    assert.equal(readFileSync(join(project, 'baru.txt'), 'utf8'), 'salam dari vi\n')
    console.log('✓ vi menyimpan file')
  }
  assert.ok(await js(`return !!document.querySelector('#terminal')`))

  // Ukuran mengikuti panel.
  const lines = async () => (await keys(`clear; echo "tinggi=$(${windows ? "$Host.UI.RawUI.WindowSize.Height" : "tput lines"})="${ENTER}`), await sleep(400), +/tinggi=(\d+)=/.exec(await screen())[1])
  const before = await lines()
  await click('growTerminal')
  await sleep(300)
  const after = await lines()
  assert.ok(after > before + 5, `${before} -> ${after}`)
  await shot('terminal-2-penuh')
  await click('growTerminal')
  await sleep(300)
  assert.equal(await lines(), before)
  console.log('✓ layar penuh dan ukuran')

  // Kolom pesan tetap utuh di atas terminal, berapa pun tingginya.
  for (const [key, times] of [[UP, 1], [UP, 20], [DOWN, 30]]) {
    await js(`document.querySelector('.lift').focus()`)
    for (let i = 0; i < times; i++) await press(key)
    await sleep(500)
    const [dock, floor, wide] = await js(`const r = (q) => document.querySelector(q).getBoundingClientRect(); return [r('#composer').bottom, r('#status').top, r('#terminal').height]`)
    assert.ok(dock <= floor + 1, `kolom pesan terpotong: ${dock} > ${floor}, terminal ${wide}`)
    await shot(`terminal-tinggi-${Math.round(wide)}`)
  }
  await js(`document.querySelector('.lift').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)

  // Salin lalu tempel.
  await keys(`clear; echo salinan${ENTER}`)
  await shows('salinan')
  await js(`const area = document.querySelector('#terminal textarea'); const data = new DataTransfer(); data.setData('text/plain', 'echo tempel-$((6*7))'); area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))`)
  await keys(ENTER)
  await shows('tempel-42')

  // Banyak terminal; masing-masing punya isi sendiri.
  await press(CTRL, SHIFT, '`')
  await until('terminal kedua', `return document.querySelectorAll('.termList > div').length === 2`)
  await gone('tempel-42')
  await keys(`echo milik-kedua${ENTER}`)
  await shows('milik-kedua')
  await shot('terminal-3-dua')
  await js(`document.querySelector('.termList [data-do=pickTerminal]').click()`)
  await shows('tempel-42')
  await press(CTRL, '`')
  await until('panel tersembunyi', `return !document.querySelector('#terminal')`)
  assert.equal(await js(`return document.activeElement.id`), 'msg')
  await press(CTRL, '`')
  await shows('tempel-42')
  await keys(`exit${ENTER}`)
  await until('exit menutup terminalnya', `return !document.querySelector('.termList')`)
  await shows('milik-kedua')
  await click('theme')
  await shot('terminal-4-terang')
  await click('closeTerminal')
  await until('panel tertutup', `return !document.querySelector('#terminal')`)
  assert.equal(await count(), 0)
  console.log('✓ banyak terminal, sembunyi, dan tutup')
})
