/** Server OpenAI-compatible tiruan: jawabannya ditentukan oleh isi pesan terakhir. */
import { createServer } from 'node:http'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const textOf = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join(''))

export function startFakeModel() {
  const requests = []
  const server = createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      if (req.headers.authorization !== 'Bearer rahasia') return res.writeHead(401).end()
      return res.end(JSON.stringify({ data: [{ id: 'model-b' }, { id: 'model-a', context_length: 64000 }] }))
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests.push(body)
    const last = body.messages.at(-1)
    const ask = textOf(body.messages.findLast((m) => m.role === 'user')?.content)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (delta, finish_reason = null) =>
      res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`)
    const call = async (name, args) => {
      send({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${requests.length}`, type: 'function', function: { name, arguments: '' } }] })
      await sleep(150)
      send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] })
      send({}, 'tool_calls')
    }
    const say = async (text, delay) => {
      for (const part of text.match(/[\s\S]{1,12}/g)) {
        if (res.destroyed) return
        send({ content: part })
        await sleep(delay)
      }
      send({}, 'stop')
    }
    // Riset panjang: berpikir dan memakai tool berkali-kali sebelum menjawab.
    if (ask.startsWith('riset')) {
      const done = body.messages.slice(body.messages.findLastIndex((m) => m.role === 'user')).filter((m) => m.role === 'tool').length
      const steps = [['read', { path: 'catatan.md' }], ['bash', { command: 'seq 1 400; sleep 1.2' }], ['bash', { command: 'echo rahasia-gagal; exit 3' }], ['bash', { command: 'sleep 2; echo beres' }], ['write', { path: 'hasil.md', content: 'satu\n' }], ['bash', { command: 'echo akhir' }]]
      send({ role: 'assistant', reasoning_content: 'Pikiran panjang. ' })
      if (!done) for (const part of ['Aku cek dulu ', 'datanya, ya.']) send({ content: part })
      if (steps[done]) await call(...steps[done])
      else await say('Ini **kesimpulannya**: kandidatnya jelas.', 5)
    } else if (last.role === 'tool') await say(`Selesai: ${textOf(last.content).slice(0, 80)}`, 5)
    else if (ask === 'cerita panjang') await say('kata '.repeat(1200), 10)
    else if (ask.startsWith('ulangi ')) await say(ask.slice(7))
    else if (ask.startsWith('browser {')) await call('browser', JSON.parse(ask.slice(8)))
    else if (ask.includes('tulis')) await call('write', { path: 'halo.txt', content: 'halo\ndunia\n' })
    else if (ask.includes('edit')) await call('edit', { path: 'halo.txt', edits: [{ oldText: 'dunia', newText: 'semua' }] })
    else if (ask.includes('perintah')) await call('bash', { command: 'touch terlarang.txt' })
    else if (ask.includes('lama')) await say('menunggu '.repeat(400), 60)
    else await say('## Struktur\n\nProyek ini punya **dua** bagian:\n\n- `src` untuk kode\n- `tests` untuk tes\n\n```js\nconst salam = "halo"\nconsole.log(salam)\n```\n', 8)
    const usage = { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 }
    res.end(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: body.model, choices: [], usage })}\n\ndata: [DONE]\n\n`)
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, requests, close: () => server.closeAllConnections() ?? server.close() }))
  )
}
