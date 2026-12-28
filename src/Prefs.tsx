import { getVersion } from '@tauri-apps/api/app'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import {
  api, errorText, type McpServer, type Mode, type Json, type Prompt, type Provider, type CustomProvider, type Resources, type UsageEntry,
  type Verdict
} from './api'
import { combo, LEVELS, MODES } from './Menus'
import { ConnectForm, CustomForm, type Draft } from './Connect'
import { t, tr } from './i18n'
import { backdrop, dismiss } from './Overlays'
import {
  addProject, ALERTS, alertUser, closeModal, COLORS, fail, modelKey, modelName, openModal, openPage, projectName, refreshDefaults,
  refreshPrompts, refreshSessions, reloadPi, removeSessions, set, setMode, isLight, setPrefs, setRules, shortPath, SHORTCUTS, toast, useApp, type Prefs as Preferences
} from './store'
import { DECISIONS, STATUS_ICON } from './Thread'
import { PETS, petOf } from './pets'
import { SCENES, sceneOf, thumbnail } from './scenes'
import { Button, Cap, Down, Field, Find, Form, Icon, Mascot, ModelIcon, Option, Soft, Spacer, Tool } from './ui'

const NPM = 'npm:'
const GROUPS: Record<number, string> = { 0: tr('Preferensi'), 5: tr('Kemampuan Pi'), 9: tr('Aplikasi') }
const PAGES: [icon: string, title: string, description: string, tags: string, body: () => ReactNode][] = [
  ['sliders', tr('Umum'), tr('Folder, tab, keyboard, dan bahasa.'), 'folder tab enter bahasa nama hemat token browser cara kerja', General],
  ['palette', tr('Tampilan'), tr('Sesuaikan tampilan ruang kerjamu.'), 'terang gelap ukuran huruf tema warna aksen lebar animasi kerapatan proses langkah ringkas terminal pemandangan pantai kota salju angkasa pet maskot kucing anjing', Appearance],
  ['layers', tr('Model dan provider'), tr('Pilih model untuk tab baru dan kelola akses provider.'), 'favorit akun login api key model bawaan kustom berpikir ollama', Models],
  ['shield', tr('Izin dan keamanan'), tr('Tentukan kapan Pi harus meminta persetujuan.'), 'mode otomatis perintah izinkan edit ditolak tepercaya git status', Security],
  ['bell', tr('Notifikasi'), tr('Pilih kapan Pi perlu memberi tahu kamu.'), 'notifikasi bunyi suara gagal selesai izin', Notifications],
  ['file', tr('Instruksi'), tr('Aturan kerja Pi untuk semua proyek atau satu folder.'), 'agents.md aturan global', Instructions],
  ['blocks', tr('Extension dan skill'), tr('Kelola kemampuan tambahan Pi.'), 'instal pasang ekstensi paket', Extensions],
  ['plug', 'MCP', tr('Hubungkan Pi dengan alat dan sumber data lain.'), 'server database sambungkan obsidian', Connections],
  ['slash', tr('Prompt tersimpan'), tr('Ketik / di kolom pesan untuk memanggil prompt.'), 'pintasan perintah slash', Prompts],
  ['chart', tr('Pemakaian'), tr('Ringkasan token dan biaya selama tujuh hari terakhir.'), 'token biaya penggunaan', Usage],
  ['data', tr('Data'), tr('Kelola percakapan yang tersimpan di komputer ini.'), 'ekspor hapus penyimpanan riwayat', Data],
  ['keys', tr('Pintasan dan Tentang'), tr('Atur keyboard dan lihat informasi aplikasi.'), 'shortcut cek pembaruan versi tombol update', About]
]

// ---------- bagian yang dipakai bersama ----------
const Row = ({ title, sub, children, cls = '' }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; cls?: string }) => (
  <div className={`setting ${cls}`}>
    <div className="desc">
      <span>{title}</span>
      {sub && <small>{sub}</small>}
    </div>
    {children}
  </div>
)
const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <>
    {title && <h3 className="sectionTitle">{title}</h3>}
    <div className="group">{children}</div>
  </>
)
const Note = ({ children }: { children: ReactNode }) => <div className="note">{children}</div>
const Problem = ({ text }: { text: string }) => (text ? <p className="formError" role="alert">{t(text)}</p> : null)
const Wait = ({ children }: { children: ReactNode }) => (
  <p className="row waiting">
    <span className="spinner" />
    {children}
  </p>
)
function Toggle({ action, on, label, onChange }: { action: string; on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <Button action={action} label={label} role="switch" aria-checked={on} cls={`switch ${on ? 'yes' : ''}`} onClick={() => onChange(!on)}>
      <i />
    </Button>
  )
}
export function Choice<T extends string | number>(props: {
  name: string
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return (
    <div className="select">
      <select
        data-name={props.name} aria-label={props.label} value={props.options.findIndex(([value]) => value === props.value)}
        onChange={(e) => props.onChange(props.options[+e.target.value][0])}
      >
        {props.options.map(([value, name], i) => (
          <option key={value} value={i}>
            {name}
          </option>
        ))}
      </select>
      <Down />
    </div>
  )
}
/** Ambil data saat halaman dibuka; `reload` dipakai setelah perubahan. */
function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const turn = useRef(0)
  const reload = async () => {
    const mine = ++turn.current
    try {
      const next = await load()
      if (mine === turn.current) (setData(next), setError(''))
    } catch (e) {
      if (mine === turn.current) setError(errorText(e))
    }
  }
  useEffect(() => {
    setData(null)
    void reload()
    return () => void turn.current++
  }, deps)
  return { data, error, reload, setData }
}
function confirmRemove(title: string, body: ReactNode, submit: string, run: () => Promise<unknown>) {
  openModal(
    title,
    <Form action="confirmRemove" submit={submit} danger onCancel={closeModal} onSubmit={() => run().then(closeModal)}>
      <p>{body}</p>
    </Form>
  )
}

// ---------- kerangka ----------
export function Prefs() {
  const { page } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const open = page !== null
  const close = () => set({ page: null, float: null })
  useLayoutEffect(() => {
    if (open && !ref.current!.open) ref.current!.showModal()
    if (!open) {
      ref.current!.close()
      setQuery('')
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    scroller.current!.scrollTop = 0
    ref.current!.querySelector('#prefsList .chosen')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [page])
  const [, title, description, , Body] = PAGES[page ?? 0]
  const text = query.toLowerCase()
  const found = PAGES.map((p, i) => ({ p, i })).filter(({ p }) => `${p[1]} ${p[2]} ${p[3]} ${t(p[1])} ${t(p[2])}`.toLowerCase().includes(text))
  return (
    <dialog id="prefs" ref={ref} aria-label={t('Pengaturan')} onCancel={dismiss(close)} onPointerDown={backdrop(close)}>
      {open && (
        <>
          <nav aria-label={t('Pengaturan')}>
            <div className="row menuTitle">
              <Icon name="gear" size={21} />
              <h2>{t('Pengaturan')}</h2>
            </div>
            <Find id="findPrefs" label={t('Cari pengaturan')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <div id="prefsList">
              {found.map(({ p, i }) => (
                <div key={i} className="navItem">
                  {!query && GROUPS[i] && <Cap>{t(GROUPS[i])}</Cap>}
                  <Button action={`page:${i}`} cls={`link ${page === i ? 'chosen' : ''}`} aria-current={page === i ? 'page' : undefined} onClick={() => openPage(i)}>
                    <Icon name={p[0]} size={17} />
                    {t(p[1])}
                  </Button>
                </div>
              ))}
              {!found.length && <p>{t('Tidak ada hasil.')}</p>}
            </div>
          </nav>
          <div id="page" ref={scroller}>
            <div className="titleRow">
              <div>
                <h2>{t(title)}</h2>
                <p>{t(description)}</p>
              </div>
              <Tool action="dismissPrefs" icon="x" size={21} label={t('Tutup pengaturan')} onClick={close} />
            </div>
            <div className="pageBody" key={page}>
              <Body />
            </div>
          </div>
        </>
      )}
    </dialog>
  )
}

// ---------- Umum ----------
function DefaultFolder() {
  const { projects, prefs } = useApp()
  const pick = (folder: string) => (setPrefs({ folder }), closeModal())
  return (
    <>
      {projects.map((p) => (
        <Option key={p.path} action="setFolder" icon="folder" text={`${p.name}  ·  ${shortPath(p.path)}`} tick={p.path === prefs.folder} onClick={() => pick(p.path)} />
      ))}
      <Option action="browseFolder" icon="plus" text={t('Pilih folder lain')} onClick={async () => {
        const path = await api.chooseFolder().catch(fail)
        if (!path) return
        await addProject(null, path).catch(() => {})
        pick(path)
      }} />
    </>
  )
}
function General() {
  const { prefs, info, projects } = useApp()
  const name = prefs.name || info?.userName
  const folder = prefs.folder || projects[0]?.path
  return (
    <>
      <div className="settingBanner">
        <div>
          <h3>Pi Desktop</h3>
          <span>{prefs.lang === 'en' ? `${name}’s workspace` : `Ruang kerja ${name}`}</span>
        </div>
        <Mascot />
      </div>
      <Group title={t('Ruang kerja')}>
        <Row title={t('Folder bawaan')} sub={t('Lokasi kerja untuk tab baru.')}>
          <Soft action="defaultFolder" icon="folder" onClick={() => openModal(t('Folder bawaan'), <DefaultFolder />)}>
            {t('Pilih folder')}
          </Soft>
        </Row>
        <div className="folderLine">
          <Icon name="folder" size={17} /> <span className="path">{folder ? shortPath(folder) : t('Belum dipilih')}</span>
        </div>
        <Row title={t('Buka lagi tab terakhir')} sub={t('Pulihkan tab saat aplikasi dibuka.')}>
          <Toggle action="bool:reopen" on={prefs.reopen} label={t('Buka lagi tab terakhir')} onChange={(reopen) => setPrefs({ reopen })} />
        </Row>
      </Group>
      <Group title={t('Cara kerja Pi')}>
        <Row title={t('Hemat token')} sub={t('Pi mengerjakan yang diminta saja, dan membaca seperlunya.')}>
          <Toggle action="bool:thrifty" on={prefs.thrifty} label={t('Hemat token')} onChange={(thrifty) => setPrefs({ thrifty })} />
        </Row>
        <Row title={t('Browser bawaan')} sub={t({ need: 'Dipakai Pi bila tugasnya memang butuh halaman web.', ask: 'Pi memakainya hanya bila kamu menyebut browser.', off: 'Pi tidak bisa memakainya. Kamu tetap bisa.' }[prefs.piBrowser])}>
          <Choice name="piBrowser" label={t('Browser bawaan')} value={prefs.piBrowser} options={[['need', t('Bila perlu')], ['ask', t('Bila diminta')], ['off', t('Mati')]]} onChange={(piBrowser) => setPrefs({ piBrowser })} />
        </Row>
      </Group>
      <Group title={t('Interaksi')}>
        <Row title={t('Nama panggilan')} sub={t('Dipakai di sapaan tab baru.')}>
          <input id="nick" className="inline" type="text" maxLength={30} aria-label={t('Nama panggilan')} placeholder={info?.userName} value={prefs.name} onChange={(e) => setPrefs({ name: e.target.value.trimStart() })} />
        </Row>
        <Row title={t('Fungsi tombol Enter')} sub={t(prefs.enter === 'send' ? 'Shift + Enter untuk baris baru.' : 'Ctrl + Enter untuk mengirim.')}>
          <Choice name="enter" label={t('Fungsi tombol Enter')} value={prefs.enter} options={[['send', t('Kirim pesan')], ['newline', t('Baris baru')]]} onChange={(enter) => setPrefs({ enter })} />
        </Row>
        <Row title={t('Bahasa antarmuka')}>
          <Choice name="lang" label={t('Bahasa antarmuka')} value={prefs.lang} options={[['id', 'Indonesia'], ['en', 'English']]} onChange={(lang) => setPrefs({ lang })} />
        </Row>
      </Group>
      <Note>{t('Perubahan tersimpan otomatis di komputer ini.')}</Note>
    </>
  )
}

// ---------- Tampilan ----------
const THEMES: [Preferences['theme'], string, string][] = [['light', tr('Terang'), 'sun'], ['dark', tr('Gelap'), 'moon'], ['system', tr('Ikut sistem'), 'monitor']]
const ACCENTS = [tr('Lavender'), tr('Langit'), tr('Mint'), tr('Mawar'), tr('Jingga')]
/** Kartu pilihan bergambar. */
function Pick(props: { action: string; name: string; on: boolean; view?: string; children?: React.ReactNode; onClick: () => void }) {
  const { action, name, on, view, children, onClick } = props
  return (
    <Button action={action} cls={`pick ${on ? 'chosen' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="view" style={{ backgroundImage: view }}>{children}</span>
      <span className="cut">{name}</span>
    </Button>
  )
}
function Appearance() {
  const { prefs, info } = useApp()
  const resize = (step: number) => setPrefs({ font: Math.min(22, Math.max(12, prefs.font + step)) })
  return (
    <>
      <h3 className="sectionTitle">{t('Tema')}</h3>
      <div className="themes">
        {THEMES.map(([theme, name, icon], i) => (
          <Button key={theme} action={`setTheme:${i}`} cls={`theme ${prefs.theme === theme ? 'chosen' : ''}`} aria-pressed={prefs.theme === theme} onClick={() => setPrefs({ theme })}>
            <div className={`tile t${i}`}>
              <i />
              <div>
                <b />
                <b />
                <b />
              </div>
            </div>
            <span>
              <Icon name={icon} size={15} /> {t(name)} {prefs.theme === theme && <Icon name="check" size={16} />}
            </span>
          </Button>
        ))}
      </div>
      <h3 className="sectionTitle">{t('Pemandangan')}</h3>
      <div className="picks" role="group" aria-label={t('Pemandangan')}>
        <Pick action="scene:tanpa" name={t('Tanpa gambar')} on={!prefs.art} onClick={() => setPrefs({ art: false })}>
          <Icon name="slash" size={20} />
        </Pick>
        {SCENES.map(([id, name]) => (
          <Pick key={id} action={`scene:${id}`} name={t(name)} on={prefs.art && sceneOf(prefs.scene) === id} view={thumbnail(id, isLight())} onClick={() => setPrefs({ art: true, scene: id })} />
        ))}
      </div>
      <h3 className="sectionTitle">{t('Pet')}</h3>
      <div className="picks pets" role="group" aria-label={t('Pet')}>
        <Pick action="pet:tanpa" name={t('Tanpa pet')} on={prefs.pet === 'tanpa'} onClick={() => setPrefs({ pet: 'tanpa' })}>
          <Icon name="slash" size={20} />
        </Pick>
        {PETS.map(({ id, name }) => (
          <Pick key={id} action={`pet:${id}`} name={t(name)} on={petOf(prefs.pet)?.id === id} onClick={() => setPrefs({ pet: id })}>
            <Mascot id={id} />
          </Pick>
        ))}
      </div>
      <Group>
        <Row title={t('Warna aksen')}>
          <div className="swatches">
            {COLORS.map((color, i) => (
              <Button key={color} action={`accent:${i}`} label={t(ACCENTS[i])} cls="swatch" aria-pressed={prefs.accent === i} style={{ '--sw': color } as React.CSSProperties} onClick={() => setPrefs({ accent: i })}>
                {prefs.accent === i && <Icon name="check" size={15} />}
              </Button>
            ))}
          </div>
        </Row>
        <Row title={t('Animasi')} sub={t('Gerakan pemandangan dan pet.')}>
          <Toggle action="bool:motion" on={prefs.motion} label={t('Animasi')} onChange={(motion) => setPrefs({ motion })} />
        </Row>
      </Group>
      <Group title={t('Percakapan')}>
        <Row title={t('Ukuran huruf')} sub={<span style={{ fontSize: prefs.font, color: 'var(--text)' }}>{t('Halo,')} {prefs.name || info?.userName}.</span>}>
          <div className="step">
            <Tool action="font:down" icon="minus" size={15} label={t('Perkecil teks')} disabled={prefs.font <= 12} onClick={() => resize(-1)} />
            {prefs.font} px
            <Tool action="font:up" icon="plus" size={15} label={t('Perbesar teks')} disabled={prefs.font >= 22} onClick={() => resize(1)} />
          </div>
        </Row>
        <Row title={t('Lebar chat')} sub={`${prefs.width} px`}>
          <Choice name="width" label={t('Lebar chat')} value={prefs.width} options={[[660, t('Ringkas')], [800, t('Standar')], [1024, t('Lebar')]]} onChange={(width) => setPrefs({ width })} />
        </Row>
        <Row title={t('Proses kerja Pi')} sub={t(prefs.brief ? 'Perintah, pencarian, dan pemikiran dilipat jadi satu baris.' : 'Setiap perintah dan hasilnya ditampilkan.')}>
          <Choice name="brief" label={t('Proses kerja Pi')} value={prefs.brief ? 1 : 0} options={[[1, t('Sederhana')], [0, t('Lengkap')]]} onChange={(brief) => setPrefs({ brief: !!brief })} />
        </Row>
        <Row title={t('Kerapatan')}>
          <Choice name="dense" label={t('Kerapatan')} value={prefs.dense ? 1 : 0} options={[[0, t('Lega')], [1, t('Rapat')]]} onChange={(dense) => setPrefs({ dense: !!dense })} />
        </Row>
      </Group>
    </>
  )
}

// ---------- Model dan provider ----------
const LEVEL_ORDER = Object.keys(LEVELS)
function Models() {
  const { models, defaults, prefs } = useApp()
  const [query, setQuery] = useState('')
  const accounts = useLoad(api.providers)
  const custom = useLoad(api.customList)
  const [find, setFind] = useState('')
  useEffect(() => void refreshDefaults(), [models])
  const refresh = () => (reloadPi(), accounts.reload(), custom.reload())
  const chosen = `${defaults.provider}/${defaults.model}`
  const options: [string, string][] = models.map((m) => [modelKey(m), `${modelName(m)} · ${m.provider}`])
  if (!models.some((m) => modelKey(m) === chosen)) options.unshift([chosen, t(models.length ? 'Pilihan Pi' : 'Belum ada model')])

  const matches = models
    .filter((m) => `${m.provider} ${m.id} ${m.name}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(prefs.faves.includes(modelKey(b))) - Number(prefs.faves.includes(modelKey(a))))
  const providers = (accounts.data ?? [])
    .filter((p) => !custom.data?.some((own) => own.id === p.id) && (p.apiKey || p.oauth || p.connected) && `${p.name} ${p.id}`.toLowerCase().includes(find.toLowerCase()))
    .sort((a, b) => Number(b.connected) - Number(a.connected) || rank(a) - rank(b) || a.name.localeCompare(b.name))
  const edit = (draft: Draft) =>
    openModal(t(draft.original ? 'Edit model kustom' : 'Model kustom'), <CustomForm initial={draft} onClose={(saved) => (closeModal(), saved && refresh())} />)
  return (
    <>
      <Group>
        <Row title={t('Model bawaan')} sub={t('Untuk tab baru.')}>
          <Choice name="model" label={t('Model bawaan')} value={chosen} options={options} onChange={(key) => {
            const model = models.find((m) => modelKey(m) === key)
            if (model) void api.setDefaultModel(model.provider, model.id).then(() => (refreshDefaults(), reloadPi()), fail)
          }} />
        </Row>
        <Row title={t('Tingkat berpikir')}>
          <Choice name="think" label={t('Tingkat berpikir bawaan')} value={defaults.level ?? 'medium'} options={LEVEL_ORDER.map((level) => [level, t(LEVELS[level])] as const)} onChange={(level) => api.setDefaultLevel(level).then(() => (refreshDefaults(), reloadPi()), fail)} />
        </Row>
      </Group>
      <Group title={t('Model favorit')}>
        {models.length > 8 && <Find label={t('Cari model')} value={query} onChange={(e) => setQuery(e.target.value)} />}
        {matches.slice(0, query ? 40 : 8).map((m) => {
          const key = modelKey(m)
          const fave = prefs.faves.includes(key)
          return (
            <Row key={key} title={<span className="row"><ModelIcon name={modelName(m)} />{modelName(m)}</span>} sub={m.provider}>
              <Tool action="fav" icon="star" cls={fave ? 'fav' : ''} label={`${t(fave ? 'Hapus favorit' : 'Favoritkan')} ${modelName(m)}`} onClick={() => setPrefs({ faves: fave ? prefs.faves.filter((f) => f !== key) : [...prefs.faves, key] })} />
            </Row>
          )
        })}
        {!models.length && <p>{t('Model muncul di sini setelah provider terhubung.')}</p>}
      </Group>
      <Group title={t('Model kustom')}>
        <Problem text={custom.error} />
        {custom.data?.map((p: CustomProvider) => (
          <Row key={p.id} title={p.id} sub={`${p.models.length} model · ${p.baseUrl || t('alamat bawaan')}`}>
            <div className="row">
              <Tool action="editCustom" icon="edit" size={17} label={`Edit ${p.id}`} onClick={() => edit({ original: p.id, id: p.id, api: p.api, ollama: false, baseUrl: p.baseUrl, apiKey: null, models: p.models, hasKey: p.hasKey })} />
              <Tool action="removeCustom" icon="trash" size={16} label={`${t('Hapus')} ${p.id}`} onClick={() => confirmRemove(t('Hapus provider kustom?'), `${p.id} · ${p.models.length} model`, t('Hapus'), () => api.customDelete(p.id).then(refresh))} />
            </div>
          </Row>
        ))}
        <Row title={t('Provider sendiri')} sub={t('OpenAI, Anthropic, Ollama, atau endpoint lain yang kompatibel.')}>
          <Soft action="custom" icon="plus" onClick={() => edit({ original: null, id: '', api: 'openai-completions', ollama: false, baseUrl: '', apiKey: '', models: [], hasKey: false })}>
            {t('Tambah')}
          </Soft>
        </Row>
      </Group>
      <Group title={t('Provider')}>
        <Problem text={accounts.error} />
        {!accounts.data && !accounts.error && <Wait>{t('Memuat provider…')}</Wait>}
        {accounts.data && <Find label={t('Cari provider')} value={find} onChange={(e) => setFind(e.target.value)} />}
        {providers.slice(0, find ? 40 : Math.max(6, providers.filter((p) => p.connected).length)).map((p) => (
          <Row key={p.id} title={p.name} sub={p.connected ? <span className="allowed">{t('Terhubung')}</span> : t('Belum terhubung')}>
            {p.stored ? (
              <Soft action="disconnect" onClick={() => api.logout(p.id).then(refresh, fail)}>
                {t('Putuskan')}
              </Soft>
            ) : (
              <Soft action="connect" onClick={() => openModal(`${t('Hubungkan')} ${p.name}`, <ConnectForm provider={p} onDone={() => (closeModal(), refresh())} />, () => api.cancelLogin().catch(() => {}))}>
                {t('Hubungkan')}
              </Soft>
            )}
          </Row>
        ))}
      </Group>
      <Note>{t('Akun dan API key disimpan oleh Pi di komputer ini, sama dengan yang dipakai pi di terminal.')}</Note>
    </>
  )
}
const KNOWN = ['anthropic', 'openai', 'openai-codex', 'deepseek', 'google', 'openrouter']
const rank = (p: Provider) => (KNOWN.indexOf(p.id) + 1 || 99)

// ---------- Izin ----------
function AddRule({ kind }: { kind: 'allow' | 'deny' }) {
  const { rules } = useApp()
  const [text, setText] = useState('')
  return (
    <Form action="saveRule" submit={t('Tambah')} onCancel={closeModal} onSubmit={async () => {
      const rule = text.trim()
      if (!rule) throw new Error(tr('Isi perintahnya dulu.'))
      if (rules[kind].includes(rule)) throw new Error(tr('Perintah ini sudah ada di daftar.'))
      await setRules({ [kind]: [...rules[kind], rule] })
      closeModal()
    }}>
      <Field label={t('Perintah')} id="ruleText" className="mono" value={text} placeholder="git status" onChange={(e) => setText(e.target.value)} />
    </Form>
  )
}
function RuleList({ kind, title, sub }: { kind: 'allow' | 'deny'; title: string; sub: string }) {
  const { rules } = useApp()
  return (
    <Group>
      <Row title={title} sub={sub}>
        <Soft action={`rule:${kind}`} icon="plus" onClick={() => openModal(title, <AddRule kind={kind} />)}>
          {t('Tambah')}
        </Soft>
      </Row>
      {rules[kind].map((rule) => (
        <div className="rule" key={rule}>
          <span className={`bullet ${kind}`} />
          <code>{rule}</code>
          <Spacer />
          <Tool action={`dropRule:${kind}`} icon="x" size={16} label={`${t('Hapus')} ${rule}`} onClick={() => setRules({ [kind]: rules[kind].filter((r) => r !== rule) })} />
        </div>
      ))}
    </Group>
  )
}
function Security() {
  const { rules } = useApp()
  const [text, setText] = useState('git status')
  const [verdict, setVerdict] = useState<Verdict>('empty')
  const trusted = useLoad(api.trustedFolders)
  useEffect(() => {
    let live = true
    // Tunggu sebentar supaya aturan yang baru disimpan sudah berlaku.
    const timer = setTimeout(() => api.previewRule(text.trim()).then((v) => live && setVerdict(v), fail), 60)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text, rules])
  const trust = (path: string, on: boolean) => api.trustFolder(path, on).then(() => (trusted.reload(), reloadPi()))
  return (
    <>
      <Group>
        <Row title={t('Mode izin')} sub={t(MODES.find(([mode]) => mode === rules.mode)![2])}>
          <Choice<Mode> name="perm" label={t('Pilih mode izin')} value={rules.mode} options={MODES.map(([mode, name]) => [mode, t(name)] as const)} onChange={setMode} />
        </Row>
      </Group>
      <div className="tester">
        <div className="row">
          <Icon name="terminal" size={18} />
          <b>{t('Uji perintah')}</b>
          <Spacer />
          <small>{t('Tidak dijalankan')}</small>
        </div>
        <label className="testbox">
          <b>$</b>
          <input id="tryCmd" aria-label={t('Uji perintah')} value={text} placeholder="git status" autoComplete="off" spellCheck={false} onChange={(e) => setText(e.target.value)} />
        </label>
        <div id="result" aria-live="polite">
          {verdict === 'empty' ? (
            t('Ketik perintah untuk melihat hasilnya.')
          ) : (
            <>
              <span className={DECISIONS[verdict][0]}>
                <Icon name={STATUS_ICON[DECISIONS[verdict][0]]} size={15} />
                {t(DECISIONS[verdict][1])}
              </span>
              {t(DECISIONS[verdict][2])}
            </>
          )}
        </div>
      </div>
      <RuleList kind="allow" title={t('Selalu boleh')} sub={t('Hanya perintah yang sama persis.')} />
      <RuleList kind="deny" title={t('Selalu ditolak')} sub={t('Mengalahkan semua izin lain.')} />
      <Group>
        <Row title={t('Folder tepercaya')} sub={t('Pi boleh memuat extension, skill, dan pengaturan dari .pi di folder ini.')}>
          <Soft action="rule:trusted" icon="plus" onClick={() => api.chooseFolder().then((path) => (path ? trust(path, true) : undefined)).catch(fail)}>
            {t('Tambah')}
          </Soft>
        </Row>
        <Problem text={trusted.error} />
        {trusted.data?.map((path) => (
          <div className="rule" key={path}>
            <span className="bullet trusted" />
            <code>{shortPath(path)}</code>
            <Spacer />
            <Tool action="dropRule:trusted" icon="x" size={16} label={`${t('Hapus')} ${path}`} onClick={() => trust(path, false).catch(fail)} />
          </div>
        ))}
      </Group>
      <Note>{t('Aturan mencocokkan teks perintah, jadi bukan pengaman penuh. Pi tetap berjalan dengan izin akunmu di komputer ini.')}</Note>
    </>
  )
}

// ---------- Notifikasi ----------
const ALERT_INFO = [tr('Saat jawaban di tab lain sudah siap.'), tr('Ketika Pi menunggu persetujuanmu.'), tr('Saat sebuah tugas tidak bisa diselesaikan.'), tr('Bunyikan nada singkat saat ada pemberitahuan.')]
const SAMPLES = [tr('Tinjauan kode sudah siap.'), tr('Pi ingin menjalankan git log.'), tr('Koneksi ke provider terputus.')]
function Notifications() {
  const { prefs } = useApp()
  const [sample, setSample] = useState(0)
  const names = [...ALERTS, tr('Suara notifikasi')]
  return (
    <>
      <Group>
        {names.map((name, i) => (
          <Row key={name} title={t(name)} sub={t(ALERT_INFO[i])}>
            <Toggle action={`alert:${i}`} on={prefs.alerts[i]} label={t(name)} onChange={(on) => setPrefs({ alerts: prefs.alerts.map((old, n) => (n === i ? on : old)) })} />
          </Row>
        ))}
      </Group>
      <div className="previewAlert">
        <div className="row">
          <img src="./pi.svg" width="19" alt="" />
          Pi Desktop <Spacer />
          <small>{t('Sekarang')}</small>
        </div>
        <h3>{t(names[sample])}</h3>
        <small>{t(SAMPLES[sample])}</small>
      </div>
      <Row title={t('Contoh notifikasi')} sub={t('Dikirim lewat notifikasi desktop.')}>
        <div className="row">
          <Choice name="testAlert" label={t('Jenis notifikasi')} value={sample} options={ALERTS.map((name, i) => [i, t(name)] as const)} onChange={setSample} />
          <Soft action="testAlert" onClick={() => alertUser(sample, t(SAMPLES[sample]), true) || toast(tr('Notifikasi ini sedang dimatikan.'))}>
            {t('Coba')}
          </Soft>
        </div>
      </Row>
    </>
  )
}

// ---------- Instruksi ----------
function Instructions() {
  const { projects } = useApp()
  const [scope, setScope] = useState('')
  const file = useLoad(() => api.instructions(scope || null), [scope])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  useEffect(() => void (file.data && setText(file.data.text)), [file.data])
  const changed = !!file.data && text !== file.data.text
  const save = async () => {
    setError('')
    try {
      await api.saveInstructions(scope || null, file.data!.text, text)
      file.setData({ ...file.data!, text })
      reloadPi()
      toast(tr('Instruksi disimpan. Berlaku mulai pesan berikutnya.'))
    } catch (e) {
      setError(errorText(e))
    }
  }
  const choose = (next: string) => {
    if (!changed) return setScope(next)
    confirmRemove(t('Buang perubahan?'), t('Perubahan di editor belum disimpan.'), t('Buang'), async () => setScope(next))
  }
  return (
    <>
      <Choice name="scope" label={t('Lingkup instruksi')} value={scope} options={[['', t('Semua proyek')], ...projects.map((p) => [p.path, p.name] as const)]} onChange={choose} />
      <Problem text={file.error || error} />
      <div className="editor">
        <div className="row">
          <Icon name="file" size={16} />
          {file.data?.name ?? 'AGENTS.md'} <Spacer />
          <small id="saved" className={changed ? 'query' : ''}>{t(changed ? 'Belum disimpan' : 'Tersimpan')}</small>
        </div>
        <textarea id="rules" spellCheck={false} disabled={!file.data} placeholder={t('Tulis instruksi khusus di sini…')} aria-label={t('Isi AGENTS.md')} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <Row title={t('Berkas instruksi')} sub={file.data && <span className="path">{shortPath(file.data.path)}</span>}>
        <Button action="saveRules" cls="primary" disabled={!changed} onClick={save}>
          {t('Simpan')}
        </Button>
      </Row>
    </>
  )
}

// ---------- Extension dan skill ----------
function Install({ onDone }: { onDone: () => void }) {
  const [source, setSource] = useState('')
  return (
    <Form action="doInstall" submit={t('Pasang')} onCancel={closeModal} onSubmit={() => api.installPackage(source).then(onDone)}>
      <Field label={t('Sumber paket')} id="packageSource" className="mono" value={source} placeholder="npm:nama-paket" onChange={(e) => setSource(e.target.value)} />
      <p>{t('Paket npm, git, atau folder di komputer. Extension bisa menjalankan kode dengan izin akunmu, jadi pasang hanya dari sumber yang kamu percaya.')}</p>
    </Form>
  )
}
const packageName = (source: string) => (source.startsWith(NPM) ? source.slice(NPM.length) : source)
function Extensions() {
  const { data, error, reload } = useLoad(api.resources)
  const changed = () => (reload(), reloadPi())
  const list = (kind: Resources['items'][number]['kind'], title: string, blank: string) => {
    const items = data!.items.filter((item) => item.kind === kind)
    return (
      <Group title={title}>
        {items.map((item) => (
          <Row key={item.path} title={item.name} sub={item.package ? packageName(item.package) : <span className="path">{shortPath(item.path)}</span>}>
            <Toggle action="ext" on={item.enabled} label={`${t('Aktifkan')} ${item.name}`} onChange={(on) => api.toggleResource(item.path, on).then(changed, fail)} />
          </Row>
        ))}
        {!items.length && <p>{blank}</p>}
      </Group>
    )
  }
  return (
    <>
      <Problem text={error} />
      {!data && !error && <Wait>{t('Memuat…')}</Wait>}
      {data && (
        <>
          <Group title={t('Paket')}>
            {data.packages.map((p) => (
              <Row key={p.source} title={packageName(p.source)} sub={p.installed ? t('Terpasang') : <span className="query">{t('Belum terpasang di komputer ini')}</span>}>
                <Tool action="remove:extensions" icon="trash" size={16} label={`${t('Hapus')} ${p.source}`} onClick={() => confirmRemove(t('Hapus paket?'), packageName(p.source), t('Hapus'), () => api.removePackage(p.source).then(changed))} />
              </Row>
            ))}
            <Row title={t('Tambah kemampuan')} sub={t('Extension, skill, prompt, atau tema dalam satu paket.')}>
              <Soft action="install" icon="plus" onClick={() => openModal(t('Pasang paket'), <Install onDone={() => (closeModal(), changed(), toast(tr('Paket terpasang.')))} />)}>
                {t('Pasang')}
              </Soft>
            </Row>
          </Group>
          {list('extensions', 'Extension', t('Belum ada extension.'))}
          {list('skills', 'Skill', t('Belum ada skill.'))}
        </>
      )}
      <Note>{t('Daftar ini sama dengan yang dipakai pi di terminal. Perubahan berlaku mulai pesan berikutnya.')}</Note>
    </>
  )
}

// ---------- MCP ----------
function AddServer({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [token, setToken] = useState('')
  const remote = /^https?:\/\//.test(target.trim())
  return (
    <Form action="addMcp" submit={t('Tambah server')} onCancel={closeModal} onSubmit={() => api.mcpAdd(name.trim(), target.trim(), token.trim()).then(onDone)}>
      <Field label={t('Nama server')} id="mcpName" value={name} placeholder="docs" onChange={(e) => setName(e.target.value)} />
      <Field label={t('URL atau perintah')} id="mcpTarget" className="mono" value={target} placeholder="https://contoh.com/mcp" onChange={(e) => setTarget(e.target.value)} />
      {remote && <Field label={t('Variabel lingkungan berisi token (opsional)')} className="mono" value={token} placeholder="DOCS_TOKEN" onChange={(e) => setToken(e.target.value)} />}
      <p>{t('Server lokal dijalankan sebagai program di komputermu. Pakai hanya yang kamu percaya.')}</p>
    </Form>
  )
}
const MCP_STATE: Record<string, [string, string]> = {
  connected: ['allowed', tr('Terhubung')], failed: ['blocked', tr('Gagal terhubung')], 'needs-auth': ['query', tr('Perlu login')], disabled: ['', tr('Nonaktif')]
}
function Connections() {
  const servers = useLoad(api.mcpServers)
  const status = useLoad(async () => ((await api.mcpServers()).some((s) => s.enabled) ? api.mcpStatus() : []))
  const pi = useLoad(api.piVersion)
  const tooOld = /^0\.(\d+)\./.test(pi.data ?? '') && Number(pi.data!.split('.')[1]) < 99
  const [signing, setSigning] = useState('')
  const changed = () => (servers.reload(), status.setData(null), status.reload(), reloadPi())
  const stateOf = (server: McpServer): Json | undefined => status.data?.find((s) => s.name === server.name)
  if (tooOld) return <Problem text={tr('MCP butuh pi 0.99 atau lebih baru. Perbarui di Pintasan dan Tentang.')} />
  return (
    <>
      <Problem text={servers.error || status.error} />
      <Group>
        {servers.data?.map((s) => {
          const now = stateOf(s)
          const [style, name] = s.enabled ? (MCP_STATE[now?.state] ?? ['', status.error ? tr('Tidak diketahui') : tr('Memeriksa…')]) : MCP_STATE.disabled
          return (
            <Row key={s.name} title={s.name} sub={<><span className="path">{s.address}</span>{now?.error && s.enabled && <span className="blocked">{now.error}</span>}</>}>
              <div className="row">
                <small className={style}>{t(name)}</small>
                {now?.state === 'needs-auth' && s.enabled && (
                  <Soft action="mcpLogin" disabled={!!signing} onClick={() => {
                    setSigning(s.name)
                    toast(tr('Selesaikan login di browser.'), 6000)
                    void api.mcpLogin(s.name).then(changed, fail).finally(() => setSigning(''))
                  }}>
                    {signing === s.name ? <span className="spinner" /> : 'Login'}
                  </Soft>
                )}
                <Toggle action="mcp" on={s.enabled} label={`${t('Aktifkan')} ${s.name}`} onChange={(on) => api.mcpEnable(s.name, on).then(changed, fail)} />
                <Tool action="remove:mcp" icon="trash" size={16} label={`${t('Hapus')} ${s.name}`} onClick={() => confirmRemove(t('Hapus server?'), s.name, t('Hapus'), () => api.mcpRemove(s.name).then(changed))} />
              </div>
            </Row>
          )
        })}
        <Row title={t('Server MCP')} sub={t('Lewat URL atau program lokal.')}>
          <Soft action="newMcp" icon="plus" onClick={() => openModal(t('Tambah server'), <AddServer onDone={() => (closeModal(), changed())} />)}>
            {t('Tambah server')}
          </Soft>
        </Row>
      </Group>
      <Note>{t('Status diperiksa dengan menghubungi setiap server yang aktif saat halaman ini dibuka.')}</Note>
    </>
  )
}

// ---------- Prompt ----------
function EditPrompt({ prompt }: { prompt: Prompt | null }) {
  const [name, setName] = useState(prompt?.name ?? '')
  const [text, setText] = useState(prompt?.text ?? '')
  return (
    <Form action="savePrompt" submit={t('Simpan')} onCancel={closeModal} onSubmit={async () => {
      if (!text.trim()) throw new Error(tr('Isi prompt perlu diisi.'))
      await api.savePrompt(prompt?.name ?? null, name.trim().replace(/^\//, ''), text)
      await refreshPrompts()
      reloadPi()
      closeModal()
    }}>
      <Field label={t('Nama perintah')} id="promptName" className="mono" value={name} placeholder="tinjau" maxLength={60} onChange={(e) => setName(e.target.value)} />
      <Field label={t('Isi prompt')}>
        <textarea id="promptText" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <p>{t('Pakai $1 atau $@ untuk menyisipkan teks yang diketik setelah perintah.')}</p>
    </Form>
  )
}
function Prompts() {
  const { prompts } = useApp()
  useEffect(() => void refreshPrompts(), [])
  const edit = (prompt: Prompt | null) => openModal(t(prompt ? 'Edit prompt' : 'Prompt baru'), <EditPrompt prompt={prompt} />)
  return (
    <Group>
      {prompts.map((p) => (
        <Row key={p.name} title={<code>/{p.name}</code>} sub={p.text.slice(0, 160)}>
          <div className="row">
            <Tool action="editPrompt" icon="edit" size={17} label={`Edit ${p.name}`} onClick={() => edit(p)} />
            <Tool action="remove:prompts" icon="trash" size={16} label={`${t('Hapus')} ${p.name}`} onClick={() => confirmRemove(t('Hapus prompt?'), `/${p.name} ${t('akan dipindahkan ke tempat sampah.')}`, t('Hapus'), () => api.deletePrompt(p.name).then(refreshPrompts).then(reloadPi))} />
          </div>
        </Row>
      ))}
      <Row title={t('Prompt baru')}>
        <Soft action="editPrompt:new" icon="plus" onClick={() => edit(null)}>
          {t('Tambah')}
        </Soft>
      </Row>
    </Group>
  )
}

// ---------- Pemakaian ----------
const DAY = 86_400_000
function Usage() {
  const { prefs, models } = useApp()
  const [by, setBy] = useState(0)
  const start = new Date(new Date().setHours(0, 0, 0, 0) - 6 * DAY)
  const { data, error } = useLoad(() => api.usage(start.getTime()))
  const money = (n: number) => `US$${n.toLocaleString(prefs.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const used = (data ?? []).filter((entry) => Date.parse(entry.time) >= start.getTime())
  const sum = (list: UsageEntry[]) => list.reduce((total, e) => ({ tokens: total.tokens + e.tokens, cost: total.cost + e.cost }), { tokens: 0, cost: 0 })
  const total = sum(used)
  const dayKey = (time: number) => new Date(time).toDateString()
  let rows: [string, { tokens: number; cost: number }][]
  if (by === 0)
    rows = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      return [
        day.toLocaleDateString(prefs.lang, { weekday: 'short', day: 'numeric', month: 'short' }),
        sum(used.filter((e) => dayKey(Date.parse(e.time)) === day.toDateString()))
      ]
    })
  else {
    const groups = new Map<string, UsageEntry[]>()
    for (const e of used) {
      const model = models.find((m) => m.id === e.model)
      const key = by === 1 ? (model ? modelName(model) : e.model) || t('Lainnya') : projectName(e.cwd)
      groups.set(key, [...(groups.get(key) ?? []), e])
    }
    rows = [...groups].map(([key, list]) => [key, sum(list)] as [string, ReturnType<typeof sum>]).sort((a, b) => b[1].tokens - a[1].tokens)
  }
  const most = Math.max(1, ...rows.map(([, row]) => row.tokens))
  return (
    <>
      <Problem text={error} />
      <div className="stats">
        <div>
          <small>{t('Total token')}</small>
          <strong>{total.tokens.toLocaleString(prefs.lang)}</strong>
        </div>
        <div>
          <small>{t('Biaya')}</small>
          <strong>{money(total.cost)}</strong>
        </div>
      </div>
      <div className="segments row">
        {[tr('Hari'), tr('Model'), tr('Proyek')].map((name, i) => (
          <Button key={name} action={`usageBy:${i}`} cls={i === by ? 'chosen' : ''} aria-pressed={i === by} onClick={() => setBy(i)}>
            {t(name)}
          </Button>
        ))}
      </div>
      <Group>
        {rows.map(([label, row]) => (
          <div className="statrow" key={label}>
            <div className="row">
              {label}
              <Spacer />
              <small>{row.tokens.toLocaleString(prefs.lang)} token</small>
              {money(row.cost)}
            </div>
            <div>
              <i style={{ width: `${(row.tokens / most) * 100}%` }} />
            </div>
          </div>
        ))}
        {!rows.length && <p>{t('Belum ada pemakaian dalam tujuh hari terakhir.')}</p>}
      </Group>
      <Note>{t('Dihitung dari percakapan yang tersimpan di komputer ini, termasuk yang dibuat lewat terminal. Biaya adalah perkiraan Pi dan bisa berbeda dari tagihan provider.')}</Note>
    </>
  )
}

// ---------- Data ----------
const PERIODS: [number, string][] = [[7, tr('7 hari')], [14, tr('14 hari')], [30, tr('30 hari')], [0, tr('Semua percakapan')]]
function Data() {
  const { sessions } = useApp()
  const folder = useLoad(api.sessionFolder)
  const [days, setDays] = useState(30)
  const [busy, setBusy] = useState(false)
  useEffect(() => void refreshSessions(), [])
  const old = sessions.filter((s) => !days || s.modified < Date.now() - days * DAY)
  return (
    <>
      <Group>
        <Row title={t('Lokasi penyimpanan')} sub={<span className="path">{shortPath(folder.data ?? '')}</span>}>
          <Icon name="data" size={20} />
        </Row>
        <Row title={t('Ekspor percakapan')} sub={`${sessions.length} ${t('percakapan dalam format JSON.')}`}>
          <Soft action="export" disabled={busy || !sessions.length} onClick={() => {
            setBusy(true)
            void api.exportSessions().then((path) => { if (path) toast(`${t('Tersimpan di')} ${shortPath(path)}`) }, fail).finally(() => setBusy(false))
          }}>
            {t('Ekspor JSON')}
          </Soft>
        </Row>
      </Group>
      <Group title={t('Kelola data')}>
        <Row title={t('Bersihkan riwayat')} sub={t('Pilih batas usia percakapan.')}>
          <Choice name="period" label={t('Usia percakapan')} value={days} options={PERIODS.map(([n, name]) => [n, t(name)] as const)} onChange={setDays} />
        </Row>
        <Row title={t(days ? 'Hapus percakapan lama' : 'Hapus semua percakapan')} sub={`${old.length} ${t('percakapan akan dipindahkan ke tempat sampah.')}`}>
          <Soft action="purge" icon="trash" cls="red" disabled={!old.length} onClick={() => confirmRemove(t('Hapus percakapan?'), `${old.length} ${t('percakapan akan dipindahkan ke tempat sampah.')}`, t('Hapus'), () => removeSessions(old.map((s) => s.path)))}>
            {t('Hapus')}
          </Soft>
        </Row>
      </Group>
      <Note>{t('Percakapan ini dipakai bersama dengan pi di terminal.')}</Note>
    </>
  )
}

// ---------- Pintasan dan Tentang ----------
const FIXED: [string, string][] = [[tr('Tutup tab'), 'Ctrl W'], [tr('Pindah tab'), 'Ctrl Tab'], [tr('Buka tab ke-1 sampai 9'), 'Ctrl 1–9'], [tr('Tampilkan panel samping'), 'Ctrl B'], [tr('Bagi layar'), 'Ctrl \\'], [tr('Hentikan Pi'), 'Esc']]
const RESERVED = ['Ctrl W', 'Ctrl T', 'Ctrl B', 'Ctrl \\', 'Ctrl C', 'Ctrl V', 'Ctrl X', 'Ctrl A', 'Ctrl Z']
function RecordKey({ index, name }: { index: number; name: string }) {
  const { prefs } = useApp()
  const [error, setError] = useState('')
  return (
    <>
      <p>{t('Tekan kombinasi baru, misalnya Ctrl + J.')}</p>
      <input id="keyInput" readOnly aria-label={`${t('Pintasan')} ${name}`} value={prefs.keys[index]} onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') return
        e.preventDefault()
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
        const next = combo(e)
        if (!/^(Ctrl|Alt) /.test(next)) return setError(tr('Sertakan Ctrl atau Alt.'))
        if (RESERVED.includes(next) || /^Ctrl [1-9]$/.test(next) || prefs.keys.some((k, i) => i !== index && k === next)) return setError(tr('Kombinasi ini sudah dipakai.'))
        setPrefs({ keys: prefs.keys.map((k, i) => (i === index ? next : k)) })
        closeModal()
      }} />
      <Problem text={error} />
    </>
  )
}
function About() {
  const { prefs, info } = useApp()
  const version = useLoad(getVersion)
  const pi = useLoad(api.piVersion)
  const [latest, setLatest] = useState('')
  const [busy, setBusy] = useState(false)
  const names = [t('Percakapan baru'), t('Cari percakapan'), t('Pengaturan')]
  const newer = !!latest && !!pi.data && latest.localeCompare(pi.data, undefined, { numeric: true }) > 0
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    void work.catch(fail).finally(() => setBusy(false))
  }
  return (
    <>
      <Group title={t('Pintasan')}>
        {names.map((name, i) => (
          <Row key={i} title={name}>
            <Soft action={`key:${i}`} onClick={() => openModal(name, <RecordKey index={i} name={name} />)}>
              {prefs.keys[i]}
            </Soft>
          </Row>
        ))}
        {FIXED.map(([name, keys]) => (
          <Row key={keys} title={t(name)}>
            <kbd>{keys}</kbd>
          </Row>
        ))}
        <Row title={t('Pintasan bawaan')} sub={t('Kembalikan ketiga pintasan yang bisa diubah.')}>
          <Soft action="resetKeys" onClick={() => (setPrefs({ keys: SHORTCUTS }), toast(tr('Pintasan dipulihkan.')))}>
            {t('Pulihkan')}
          </Soft>
        </Row>
      </Group>
      <Group title={t('Tentang')}>
        <Row title="Pi Desktop" sub={`${t('Versi')} ${version.data ?? ''}`}>
          <img src="./pi.svg" width="24" alt="" />
        </Row>
        <Row title={t('Versi Pi')} sub={!info?.piFound ? t('Pi belum terpasang.') : pi.data ? `${pi.data}${latest ? ` · ${newer ? `${t('versi')} ${latest} ${t('tersedia')}` : t('sudah yang terbaru')}` : ''}` : t(pi.error || 'Memuat…')}>
          {newer ? (
            <Button action="updatePi" cls="primary" disabled={busy} onClick={() => run(api.updatePi().then(() => (toast(tr('Pi sudah diperbarui.')), pi.reload(), reloadPi())))}>
              {busy ? <span className="spinner" /> : t('Perbarui Pi')}
            </Button>
          ) : (
            <Soft action="update" disabled={busy || !pi.data} onClick={() => run(api.latestPiVersion().then(setLatest))}>
              {busy ? <span className="spinner" /> : t('Cek pembaruan')}
            </Soft>
          )}
        </Row>
      </Group>
      <Note>{t('Pembaruan di sini hanya untuk pi. Pi Desktop sendiri diperbarui dengan memasang paket barunya.')}</Note>
    </>
  )
}
