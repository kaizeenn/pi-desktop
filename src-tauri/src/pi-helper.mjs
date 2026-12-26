/**
 * Jembatan ke pustaka pi yang terpasang, supaya login, pengaturan, extension, dan kepercayaan
 * folder tersimpan di tempat serta format yang sama dengan pi di terminal.
 * Pemakaian: node pi-helper.mjs <folder paket pi> <perintah> [argumen...]
 * stdout: satu objek JSON per baris. stdin (login): {"id","value"} untuk menjawab pertanyaan.
 */
import { basename, dirname, join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const [root, op, ...args] = process.argv.slice(2)
const [provider, type] = args
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')

const RESOURCES = { extensions: 'setExtensionPaths', skills: 'setSkillPaths' }
const sourceOf = (pkg) => (typeof pkg === 'string' ? pkg : pkg.source)

/** Aturan pola sama dengan `pi config`: "-pola" mematikan, "+pola" menyalakan. */
function toggled(list, pattern, on) {
  return [...(list ?? []).filter((p) => p.replace(/^[!+-]/, '') !== pattern), `${on ? '+' : '-'}${pattern}`]
}

async function configure(pi) {
  const agentDir = pi.getAgentDir()
  if (op === 'trust') return new pi.ProjectTrustStore(agentDir).set(args[0], args[1] === 'on' ? true : null)
  if (op === 'rename') return void pi.SessionManager.open(args[0]).appendSessionInfo(args[1])

  const settings = pi.SettingsManager.create(agentDir, agentDir)
  if (op === 'defaults') {
    const { defaultProvider, defaultModel, defaultThinkingLevel } = settings.getGlobalSettings()
    return send({ provider: defaultProvider ?? null, model: defaultModel ?? null, level: defaultThinkingLevel ?? null })
  }
  if (op === 'default-model') {
    settings.setDefaultModelAndProvider(args[0], args[1])
    return settings.flush()
  }
  if (op === 'default-level') {
    settings.setDefaultThinkingLevel(args[0])
    return settings.flush()
  }

  const packages = new pi.DefaultPackageManager({ cwd: agentDir, agentDir, settingsManager: settings })
  const resolved = await packages.resolve(async () => 'skip')
  const items = Object.keys(RESOURCES).flatMap((kind) =>
    resolved[kind].filter((r) => r.metadata.scope === 'user' && r.metadata.source !== 'builtin').map((r) => ({ ...r, kind }))
  )
  if (op === 'resources') {
    return send({
      packages: packages.listConfiguredPackages().filter((p) => p.scope === 'user').map((p) => ({ source: p.source, installed: !!p.installedPath })),
      items: items.map(({ kind, path, enabled, metadata }) => ({
        kind,
        path,
        enabled,
        name: ['SKILL.md', 'index.ts', 'index.js'].includes(basename(path)) ? basename(dirname(path)) : basename(path).replace(/\.(ts|js|mjs|md)$/, ''),
        package: metadata.origin === 'package' ? metadata.source : null
      }))
    })
  }
  if (op === 'toggle') {
    const [path, state] = args
    const item = items.find((i) => i.path === path)
    if (!item) throw new Error('Kemampuan ini sudah tidak ada')
    const { origin, baseDir, source } = item.metadata
    const config = settings.getGlobalSettings()
    if (origin === 'package') {
      const pattern = relative(baseDir ?? dirname(path), path)
      settings.setPackages(
        (config.packages ?? []).map((pkg) => {
          if (sourceOf(pkg) !== source) return pkg
          const entry = typeof pkg === 'string' ? { source: pkg } : pkg
          return { ...entry, [item.kind]: toggled(entry[item.kind], pattern, state === 'on') }
        })
      )
    } else settings[RESOURCES[item.kind]](toggled(config[item.kind], relative(baseDir ?? agentDir, path), state === 'on'))
    return settings.flush()
  }
  throw new Error(`Perintah tidak dikenal: ${op}`)
}

async function run() {
  const pi = await import(pathToFileURL(join(root, 'dist/index.js')).href)
  if (!['list', 'login', 'logout'].includes(op)) return configure(pi)
  const { ModelRuntime } = pi
  const runtime = await ModelRuntime.create({ allowModelNetwork: false })

  if (op === 'list') {
    const stored = new Set((await runtime.listCredentials()).map((c) => c.providerId))
    const providers = runtime.getProviders().map((p) => ({
      id: p.id,
      name: p.name ?? p.id,
      apiKey: !!p.auth?.apiKey?.login,
      oauth: !!p.auth?.oauth,
      stored: stored.has(p.id),
      connected: stored.has(p.id) || runtime.hasConfiguredAuth(p.id)
    }))
    return send({ kind: 'providers', providers })
  }
  if (op === 'logout') return runtime.logout(provider)

  const waiting = new Map()
  let nextId = 0
  createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, value } = JSON.parse(line)
    waiting.get(id)?.(value)
    waiting.delete(id)
  })
  await runtime.login(provider, type, {
    prompt: ({ signal, ...prompt }) =>
      new Promise((resolve, reject) => {
        const id = `auth-${++nextId}`
        signal?.addEventListener('abort', () => {
          waiting.delete(id)
          send({ kind: 'dismiss', id })
          reject(new Error('Login dibatalkan'))
        })
        waiting.set(id, resolve)
        send({ kind: 'ask', ask: { ...prompt, id } })
      }),
    notify: (event) => {
      if (event.type === 'auth_url')
        send({ kind: 'info', message: event.instructions ?? 'Selesaikan login di browser.', url: event.url, open: true })
      else if (event.type === 'device_code')
        send({ kind: 'info', message: 'Masukkan kode ini di browser.', url: event.verificationUri, code: event.userCode, open: true })
      else send({ kind: 'info', message: event.message, url: event.links?.[0]?.url })
    }
  })
}

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(String(error?.message ?? error))
    process.exit(1)
  }
)
