import { useEffect, useRef, useState } from 'react'
import { api, errorText, type CustomDraft, type CustomModel, type FoundModel, type Json, type Provider } from './api'
import { LEVELS } from './Menus'
import { t, tr } from './i18n'
import { closeModal, fail } from './store'
import { Button, Cut, Field, Find, Form, Icon, Option, Soft, Spacer, Tool } from './ui'

// ---------- login akun dan API key ----------
export function ConnectForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const [started, setStarted] = useState(false)
  const [ask, setAsk] = useState<Json | null>(null)
  const [infos, setInfos] = useState<Json[]>([])
  const [error, setError] = useState('')
  const alive = useRef(true)

  const start = async (kind: 'api_key' | 'oauth') => {
    setStarted(true)
    setError('')
    setInfos([])
    try {
      await api.login(provider.id, kind)
      if (alive.current) onDone()
    } catch (e) {
      if (!alive.current) return
      setError(errorText(e))
      setAsk(null)
      setStarted(false)
    }
  }
  useEffect(() => {
    alive.current = true
    const stop = api.onAuth((m) => {
      if (m.kind === 'ask') setAsk(m.ask)
      else if (m.kind === 'dismiss') setAsk((now) => (now?.id === m.id ? null : now))
      else setInfos((old) => [...old, m].slice(-3))
    })
    // Hanya satu cara masuk: tidak perlu bertanya dulu.
    if (provider.apiKey !== provider.oauth) void stop.then(() => void (alive.current && start(provider.oauth ? 'oauth' : 'api_key')))
    return () => {
      alive.current = false
      void stop.then((off) => off())
    }
  }, [])

  if (!started)
    return (
      <>
        {error && <p className="formError" role="alert">{t(error)}</p>}
        {provider.oauth && <Option action="loginAccount" icon="plug" text={t('Masuk dengan akun')} onClick={() => start('oauth')} />}
        {provider.apiKey && <Option action="loginKey" icon="keys" text={t('Pakai API key')} onClick={() => start('api_key')} />}
      </>
    )
  return (
    <>
      {infos.map((info, i) => (
        <div key={i} className="authInfo">
          {info.message && <p>{info.message}</p>}
          {info.code && <code className="code">{info.code}</code>}
          {info.url && (
            <Soft action="openLogin" onClick={() => api.openUrl(info.url).catch(fail)}>
              {t('Buka halaman login')}
            </Soft>
          )}
        </div>
      ))}
      {ask ? (
        <Answer
          key={ask.id} ask={ask}
          onAnswer={(value) => {
            setAsk(null)
            void api.answerLogin(ask.id, value).catch(fail)
          }}
        />
      ) : (
        <p className="row waiting">
          <span className="spinner" />
          {t('Menunggu…')}
        </p>
      )}
    </>
  )
}
function Answer({ ask, onAnswer }: { ask: Json; onAnswer: (value: string) => void }) {
  const [value, setValue] = useState('')
  if (ask.type === 'select')
    return (
      <>
        <p>{ask.message}</p>
        {ask.options.map((o: Json) => (
          <Option key={o.id} action="answerLogin" text={o.label} extra={o.description && <small>{o.description}</small>} onClick={() => onAnswer(o.id)} />
        ))}
      </>
    )
  return (
    <Form action="answerLogin" submit={t('Lanjut')} onCancel={closeModal} onSubmit={() => onAnswer(value.trim())}>
      <Field label={ask.message} autoFocus type={ask.type === 'secret' ? 'password' : 'text'} placeholder={ask.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
    </Form>
  )
}

// ---------- model kustom ----------
export type Draft = CustomDraft & { hasKey: boolean }
const STYLES = [
  { key: 'openai', name: 'OpenAI', api: 'openai-completions', hint: 'https://api.contoh.com/v1' },
  { key: 'anthropic', name: 'Anthropic', api: 'anthropic-messages', hint: 'https://api.contoh.com' },
  { key: 'ollama', name: 'Ollama', api: 'openai-completions', hint: 'http://localhost:11434' }
]
const newModel = (model: FoundModel): CustomModel => ({ reasoning: 'xhigh', vision: true, ...model })
function suggestName(url: string) {
  try {
    const { hostname, port } = new URL(url.includes('://') ? url : `https://${url}`)
    return `custom-${hostname.replace(/^(www|api)\./, '')}${port ? `-${port}` : ''}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
  } catch {
    return ''
  }
}

export function CustomForm({ initial, onClose }: { initial: Draft; onClose: (saved: boolean) => void }) {
  const [draft, setDraft] = useState(initial)
  const [found, setFound] = useState<FoundModel[]>([])
  const [filter, setFilter] = useState('')
  const [manual, setManual] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isNew = !initial.original
  const style = draft.ollama ? 'ollama' : draft.api === 'anthropic-messages' ? 'anthropic' : 'openai'
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const setModel = (id: string, patch: Partial<CustomModel>) => set({ models: draft.models.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
  const has = (id: string) => draft.models.some((m) => m.id === id)
  const toggle = (id: string) => {
    const model = found.find((m) => m.id === id) ?? { id, contextWindow: null, maxTokens: null }
    set({ models: has(id) ? draft.models.filter((m) => m.id !== id) : [...draft.models, newModel(model)] })
  }
  const addManual = () => {
    const id = manual.trim()
    if (id && !has(id)) toggle(id)
    setManual('')
  }
  const probe = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await api.customProbe(draft.baseUrl, draft.apiKey, initial.original)
      set({ baseUrl: result.baseUrl })
      setFound(result.models)
      if (!result.models.length) setError(tr('Endpoint terhubung, tapi tidak punya model. Tambahkan ID model secara manual.'))
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  return (
    <Form
      action="saveCustom" submit={t('Simpan')} disabled={busy || (isNew && !draft.models.length)} onCancel={() => onClose(false)}
      onSubmit={async () => {
        const { hasKey: _, ...body } = draft
        await api.customSave({ ...body, id: draft.id.trim() || suggestName(draft.baseUrl) })
        onClose(true)
      }}
    >
      {isNew && (
        <div className="segments row" role="group" aria-label={t('Jenis endpoint')}>
          {STYLES.map((s) => (
            <Button key={s.key} action={`style:${s.key}`} cls={style === s.key ? 'chosen' : ''} aria-pressed={style === s.key} onClick={() => (set({ api: s.api, ollama: s.key === 'ollama' }), setFound([]))}>
              {s.name}
            </Button>
          ))}
        </div>
      )}
      <Field label={t('Alamat endpoint')} id="customUrl" className="mono" value={draft.baseUrl} placeholder={STYLES.find((s) => s.key === style)!.hint} onChange={(e) => set({ baseUrl: e.target.value })} />
      <Field label="API key" id="customKey" type="password" value={draft.apiKey ?? ''} placeholder={t(initial.hasKey ? 'Tersimpan, isi untuk mengganti' : 'Kosongkan bila tidak perlu')} onChange={(e) => set({ apiKey: e.target.value || (isNew ? '' : null) })} />
      <Field label={t('Nama provider')} id="customName" value={draft.id} placeholder={suggestName(draft.baseUrl) || t('provider-saya')} onChange={(e) => set({ id: e.target.value })} />
      {style !== 'anthropic' && (
        <Soft action="probe" icon="layers" disabled={busy || !draft.baseUrl.trim()} onClick={probe}>
          {t(busy ? 'Memuat…' : 'Ambil daftar model')}
        </Soft>
      )}
      {error && <p className="formError" role="alert">{t(error)}</p>}
      {found.length > 0 && (
        <div className="foundModels">
          {found.length > 8 && <Find label={t('Cari model')} value={filter} onChange={(e) => setFilter(e.target.value)} />}
          <div className="options">
            {found.filter(({ id }) => id.toLowerCase().includes(filter.toLowerCase())).map(({ id }) => (
              <Option key={id} action="toggleModel" text={id} tick={has(id)} onClick={() => toggle(id)} />
            ))}
          </div>
        </div>
      )}
      <Field label={t('Tambah ID model secara manual')}>
        <div className="row">
          <input
            id="customModel" type="text" className="mono" value={manual} spellCheck={false} onChange={(e) => setManual(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !manual.trim()) return
              e.preventDefault()
              addManual()
            }}
          />
          <Soft action="addModel" disabled={!manual.trim()} onClick={addManual}>
            {t('Tambah')}
          </Soft>
        </div>
      </Field>
      {draft.models.map((m) => (
        <details key={m.id} className="modelDetail">
          <summary className="row">
            <Icon name="right" size={14} />
            <Cut>{m.id}</Cut>
            <Spacer />
            <small>{t(LEVELS[m.reasoning] ?? m.reasoning)}</small>
            <Tool action="dropModel" icon="x" size={15} label={`${t('Hapus')} ${m.id}`} onClick={(e) => (e.preventDefault(), toggle(m.id))} />
          </summary>
          <div className="modelFields">
            <Field label={t('Berpikir paling tinggi')}>
              <div className="select">
                <select value={m.reasoning} onChange={(e) => setModel(m.id, { reasoning: e.target.value })}>
                  {Object.keys(LEVELS).filter((level) => level !== 'max').map((level) => (
                    <option key={level} value={level}>
                      {t(LEVELS[level])}
                    </option>
                  ))}
                </select>
                <Icon name="down" size={14} />
              </div>
            </Field>
            <Field label={t('Konteks (token)')} type="number" min={0} placeholder="128000" value={m.contextWindow ?? ''} onChange={(e) => setModel(m.id, { contextWindow: e.target.valueAsNumber || null })} />
            <Field label={t('Output (token)')} type="number" min={0} placeholder="16384" value={m.maxTokens ?? ''} onChange={(e) => setModel(m.id, { maxTokens: e.target.valueAsNumber || null })} />
            <label className="row">
              <input type="checkbox" checked={m.vision} onChange={(e) => setModel(m.id, { vision: e.target.checked })} />
              {t('Bisa membaca gambar')}
            </label>
          </div>
        </details>
      ))}
    </Form>
  )
}
