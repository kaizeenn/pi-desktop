/** Memilih pemandangan dan pet: gambar malam dan siang, gerakannya, sapaannya, dan tersimpan sesudah dibuka lagi. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, js, launch, model, motion, press, project, quit, run, see, shot, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto' }))
const saved = () => JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8')).prefs
const page = async () => { await press('\uE009', ','); await click('page:1'); await until('pilihan', `return document.querySelectorAll('.pick').length === 15`) }
/** Gambar pemandangan benar-benar termuat, bukan hanya alamatnya yang terpasang. */
const loaded = (selector) => until(`gambar ${selector}`, `
  const found = getComputedStyle(document.querySelector('${selector}')).backgroundImage.match(/url\\("(.+?)"\\)/)
  if (!found) return false
  const image = window.__images ??= {}
  image[found[1]] ??= Object.assign(new Image(), { src: found[1] })
  return image[found[1]].naturalWidth > 0`)
const MOVES = { pantai: '.boat', kota: '.plane, .balloon', salju: '.flake', angkasa: '.astronaut' }

// Dibagi dua supaya tiap bagian singkat: BAGIAN=1 pantai dan kota, 2 salju dan angkasa, kosong semuanya.
const part = Number(process.env.BAGIAN || 0)
const scenes = Object.keys(MOVES).filter((_, i) => !part || Math.floor(i / 2) === part - 1)

await run(async () => {
  await see('Selamat malam,')
  // Di layar uji tidak ada pengelola jendela, jadi jendelanya tidak pernah mendapat fokus dan gerakannya berhenti.
  await js(`document.hasFocus = () => true`)
  await motion()
  assert.ok(await js(`return !!document.querySelector('.petArt.kucing') && !document.querySelector('.world')`), 'bawaannya tetap pegunungan dan kucing')
  await page()
  await loaded('.pick .view[style*=url]')
  await shot('pilihan')
  const pets = part === 2 ? ['rubah', 'panda'] : ['anjing', 'kelinci', 'rubah', 'panda']
  for (const [i, scene] of scenes.entries()) {
    await click(`scene:${scene}`)
    await click(`pet:${pets[i]}`)
    await until('tersimpan', `return document.querySelectorAll('.pick.chosen').length === 2`)
    await click('dismissPrefs')
    for (const time of ['malam', 'siang']) {
      await until(`${scene} ${time}`, `return !!document.querySelector('#scene.${scene}${time === 'siang' ? '.day' : ':not(.day)'} .world')`)
      await loaded('.world')
      const where = `const e = document.querySelector('${MOVES[scene]}'); return getComputedStyle(e).transform`
      const before = await js(where)
      await until('benda bergerak', `${where.replace('return ', 'return (')}) !== ${JSON.stringify(before)}`)
      await shot(`${scene}-${time}`)
      await click('theme')
    }
    assert.ok(await js(`return !!document.querySelector('#welcome .petArt.${pets[i]} .eyes')`), `pet ${pets[i]} tampil`)
    if (pets[i] === 'anjing') { await click('pet'); await see('Guk guk! Ketik /') }
    await page()
  }
  console.log('✓ ' + scenes.join(', ') + ': malam dan siang')
  await click('scene:kota'); await click('pet:robot')
  await until('tersimpan', `return document.querySelector('[data-do="pet:robot"]').getAttribute('aria-pressed') === 'true'`)
  await sleep(500)
  assert.equal(saved().scene, 'kota'); assert.equal(saved().pet, 'robot')
  await quit()
  await launch()
  await until('masih kota dan robot', `return !!document.querySelector('#scene.kota') && !!document.querySelector('#welcome .petArt.robot')`)
  console.log('✓ pilihan tetap ada sesudah aplikasi dibuka lagi')
  await page()
  await click('scene:tanpa'); await click('pet:tanpa')
  await click('dismissPrefs')
  await until('tanpa pet', `return !document.querySelector('.petArt') && getComputedStyle(document.querySelector('#scene')).opacity === '0' || getComputedStyle(document.querySelector('#scene')).display === 'none'`)
  await shot('tanpa')
  console.log('✓ tanpa gambar dan tanpa pet')
})
