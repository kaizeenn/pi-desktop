/** Tool dalam bahasa Inggris. Dulu layar jatuh dengan pi sebelum 0.84.3; uji versi itu dengan PI_BIN. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const { click, config, home, js, model, project, run, see, send, shot, sleep, until } = await import('./harness.mjs')
mkdirSync(join(home, '.pi/agent'), { recursive: true })
writeFileSync(join(home, '.pi/agent/models.json'), JSON.stringify({ providers: { uji: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: 'openai-completions', apiKey: 'rahasia', models: [{ id: 'model-a' }] } } }))
writeFileSync(join(config, 'settings.json'), JSON.stringify({ prefs: { lang: 'en' }, projects: [{ name: 'p', path: project }] }))
await run(async () => {
  await see('Good evening'); await until('siap', `return !document.querySelector('[data-do=models]').disabled`)
  await send(process.env.ASK ?? 'tulis file'); await see('Allow once'); await click('Allow once'); await see('Selesai:')
  console.log('✓ bahasa Inggris dengan tool')
})
