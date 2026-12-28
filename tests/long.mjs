/** Percakapan panjang: yang terbaru langsung tampil, yang lama menyusul saat digulir, dan letak bacanya tetap. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { click, config, home, idle, js, model, project, run, see, send, sleep, until } from './harness.mjs'

mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ projects: [{ name: 'proyek-satu', path: project }], mode: 'auto' }))
const folder = join(home, '.pi/agent/sessions/--panjang--')
mkdirSync(folder, { recursive: true })
const COUNT = 60
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
const messages = Array.from({ length: COUNT }, (_, i) => [
  { role: 'user', content: `Tanya nomor ${i}.${i ? '' : '\n\n<selected_code file="/x/a.ts" lines="1-2">\nrahasia kode\n</selected_code>'}` },
  { role: 'assistant', api: 'openai-completions', provider: 'uji', model: 'model-a', usage, stopReason: 'stop', content: [{ type: 'text', text: `Jawab nomor ${i}. ${'Isi penjelasan. '.repeat(40)}\n\n## Judul ${i}\n\n1. satu\n\n   lanjutan\n\n2. dua\n\n\`\`\`js\nconst a = ${i}\n\n# bukan judul\n\`\`\`\n\nPenutup ${i}.` }] }
]).flat()
writeFileSync(join(folder, 'panjang.jsonl'), [{ type: 'session', version: 3, id: 'panjang', timestamp: '2026-01-01T00:00:00Z', cwd: project },
  ...messages.map((message, i) => ({ type: 'message', id: `m${i}`, parentId: i ? `m${i - 1}` : null, timestamp: '2026-01-01T00:00:00Z', message: { ...message, timestamp: i + 1 } }))
].map((x) => JSON.stringify(x)).join('\n') + '\n')
const count = () => js(`return document.querySelectorAll('#thread article').length`)
const bottom = () => js(`const e = document.querySelector('#thread'); return e.scrollHeight - e.scrollTop - e.clientHeight`)

await run(async () => {
  await see('Selamat')
  const title = await until('judul', `return [...document.querySelectorAll('.hrow')].find((e) => e.innerText.includes('Tanya nomor 0'))?.innerText`)
  assert.ok(!title.includes('selected_code') && !title.includes('rahasia'), title)
  await js(`[...document.querySelectorAll('.hrow button')].find((e) => e.innerText.includes('Tanya nomor 0')).click()`)
  await see(`Penutup ${COUNT - 1}.`)
  assert.ok((await count()) < 30, 'hanya yang terbaru')
  assert.ok((await bottom()) < 5)
  const shape = await js(`const p = [...document.querySelectorAll('#thread .prose')].at(-1); return [...p.children].map((e) => e.tagName + (e.className ? '.' + e.className : '')).join()`)
  assert.equal(shape, 'P,H2,OL,DIV.codeCard,P', 'potongan Markdown menyatu seperti utuh')
  console.log('✓ yang terbaru langsung tampil')

  // Digulir sedikit demi sedikit: pesan di layar tidak melompat saat yang lama ditambahkan.
  for (let i = 0; i < 200 && !(await js(`return document.querySelector('#thread').innerText.includes('Tanya nomor 0.')`)); i++) {
    const jump = await js(`const e = document.querySelector('#thread'); e.scrollTop = Math.max(0, e.scrollTop - 700);
      return new Promise((done) => requestAnimationFrame(() => { const top = e.getBoundingClientRect().top; const a = [...e.querySelectorAll('article')].find((x) => x.getBoundingClientRect().bottom > top + 5); const was = a.getBoundingClientRect().top; setTimeout(() => done(Math.abs(a.getBoundingClientRect().top - was)), 80) }))`)
    assert.ok(jump < 3, `melompat ${jump}px`)
  }
  assert.equal(await count(), COUNT)
  await see('a.ts:1-2')
  assert.ok(await js(`return !document.querySelector('#thread').innerText.includes('rahasia kode')`))
  await click('bottom')
  await until('di bawah lagi', `const e = document.querySelector('#thread'); return e.scrollHeight - e.scrollTop - e.clientHeight < 5 && document.querySelectorAll('#thread article').length < 30`)
  console.log('✓ yang lama menyusul tanpa melompat')

  await send('halo')
  await see('Proyek ini punya dua bagian')
  await idle()
  assert.ok((await bottom()) < 5, 'mengikuti jawaban')
  // Kotak pesan yang meninggi tidak menutupi ujung percakapan.
  await js(`const el = document.querySelector('#msg'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'a\\n'.repeat(8)); el.dispatchEvent(new Event('input', { bubbles: true }))`)
  await until('tetap di bawah', `const e = document.querySelector('#thread'); return document.querySelector('#msg').offsetHeight > 100 && e.scrollHeight - e.scrollTop - e.clientHeight < 5`)
  await js(`const el = document.querySelector('#msg'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'a'); el.dispatchEvent(new Event('input', { bubbles: true }))`)
  await sleep(300)
  await js(`const e = document.querySelector('#thread'); e.dispatchEvent(new WheelEvent('wheel', { deltaY: -20, bubbles: true })); e.scrollTop -= 20`)
  await sleep(300)
  await js(`const el = document.querySelector('#msg'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'a\\n'.repeat(8)); el.dispatchEvent(new Event('input', { bubbles: true }))`)
  await sleep(300)
  assert.ok((await bottom()) > 15, 'gulir pelan ke atas tidak ditarik kembali')
  console.log('✓ mengikuti jawaban')
})
process.exit()
