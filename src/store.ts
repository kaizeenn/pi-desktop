import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { api, errorText, folderName, slashed, type Attachment, type Defaults, type Info, type Json, type Mode, type Project, type Prompt, type Rules, type Session, type BrowserPage, type FileInfo } from './api'
import { setLanguage, t, tr } from './i18n'
import { sceneOf, thumbnail } from './scenes'
import { attach, emptyChat, fromHistory, reducer, textOf, detach, type Action, type Chat, type Decision } from './state'

export interface Prefs {
  theme: 'light' | 'dark' | 'system'
  accent: number
  font: number
  width: number
  dense: boolean
  motion: boolean
  art: boolean
  /** Proses kerja Pi dilipat jadi satu baris. */
  brief: boolean
  /** Aturan hemat token dan pemakaian browser untuk pi; dibaca approval-gate.js. */
  thrifty: boolean
  piBrowser: 'need' | 'ask' | 'off'
  scene: string
  pet: string
  reopen: boolean
  enter: 'send' | 'newline'
  lang: 'id' | 'en'
  /** Folder untuk tab baru. */
  folder: string
  /** Nama di sapaan; kosong berarti nama akun komputer. */
  name: string
  faves: string[]
  /** Selesai, butuh izin, gagal, suara. */
  alerts: boolean[]
  keys: string[]
  narrow: boolean
  /** Tinggi panel terminal dalam piksel. */
  terminalHeight: number
  browserWidth: number
  /** Daftar file proyek di panel browser. */
  tree: boolean
}
export const SHORTCUTS = ['Ctrl N', 'Ctrl K', 'Ctrl ,']
const defaults: Prefs = {
  theme: 'dark', accent: 0, font: 16, width: 800, dense: false, motion: true, art: true, brief: true, thrifty: true, piBrowser: 'need', scene: 'pegunungan', pet: 'kucing', reopen: true,
  enter: 'send', lang: 'id', folder: '', name: '', faves: [], alerts: [true, true, true, false],
  keys: SHORTCUTS, narrow: false, terminalHeight: 280, browserWidth: 560, tree: false
}

export interface Term {
  id: string
  name: string
  cwd: string
}
export interface Tab {
  id: string
  cwd: string
  /** Berkas percakapan; `null` selama belum ada pesan. */
  session: string | null
  name?: string
  chat: Chat
  ready: boolean
  /** Pesan yang sudah dikirim tetapi belum diterima pi. */
  pending: string | null
  model: Json | null
  /** Pilihan pengguna di tab ini, dipasang lagi bila proses pi diganti. */
  picked: { model?: Json; level?: string }
  level: string
  levels: string[]
  commands: Json[]
  stats: Json | null
  branch: string | null
  draft: string
  attachments: Attachment[]
  /** Selesai bekerja saat tab ini tidak sedang dilihat. */
  unseen: boolean
  generation: number
  /** Pesan terakhir adalah perintah milik extension, jadi info darinya adalah jawaban untuk pengguna. */
  asked: boolean
  /** Sudah ada pesan yang dikirim sejak pi milik tab ini dijalankan. */
  used: boolean
}

export interface State {
  info: Info | null
  prefs: Prefs
  projects: Project[]
  rules: Rules
  tabs: Tab[]
  /** Tab yang menerima ketikan; selalu salah satu dari `panes`. */
  active: string
  /** Tab yang terlihat, dari kiri ke kanan: satu, atau dua bila layar dibagi. */
  panes: string[]
  sessions: Session[]
  models: Json[]
  defaults: Defaults
  prompts: Prompt[]
  panel: '' | 'info'
  /** Terminal di bawah ruang kerja. Tidak terikat pada tab percakapan. */
  terminals: Term[]
  terminal: string
  terminalOpen: boolean
  browserOpen: boolean
  browserTabs: BrowserTab[]
  browserTab: string
  /** Jalur file yang editannya belum disimpan. */
  unsaved: string[]
  /** Pi sedang memakai browser. */
  browserBusy: boolean
  /** Percakapan yang sedang memakai browser, sampai Pi selesai menjawab. */
  browserBy: string
  /** Pengguna memegang browser; Pi menunggu. */
  browserHeld: boolean
  /** Yang diminta Pi saat menyerahkan browser. */
  browserReason: string
  page: number | null
  drawer: boolean
  float: { anchor: Element; render: () => ReactNode } | null
  modal: { key: number; title: string; body: ReactNode; onClose?: () => void } | null
  notice: string
  /** Pesan dari extension, terbaru di depan. Hanya selama aplikasi terbuka. */
  news: News[]
  unread: '' | 'info' | 'warning'
}
export interface News {
  text: string
  time: number
  level: 'info' | 'warning' | 'error'
}

/** Satu tab di browser: halaman situs, atau file yang digambar sendiri oleh Preview.tsx. */
export interface BrowserTab {
  id: string
  page: BrowserPage
  /** Ada bila tab ini menampilkan file di komputer. */
  file?: FileInfo
  /** Gambar dari percakapan, tanpa file. */
  image?: string
  /** Tab yang membukanya; menutup tab ini kembali ke sana. */
  opener?: string
  /** Digambar oleh WebView. File PDF, HTML, dan media juga begitu. */
  web: boolean
  /** Isinya dibuka di editor, juga untuk file yang biasanya ditampilkan. */
  edit?: boolean
  goto?: { line: number }
}
export const NO_PAGE: BrowserPage = { url: '', title: '', loading: false, back: false, forward: false }
let state: State = {
  info: null, prefs: defaults, projects: [], rules: { mode: 'ask', allow: [], deny: [] }, tabs: [], active: '', panes: [],
  sessions: [], models: [], defaults: { provider: null, model: null, level: null }, prompts: [], panel: '',
  terminals: [], terminal: '', terminalOpen: false, browserOpen: false, browserTabs: [], browserTab: '', unsaved: [], browserBusy: false, browserBy: '', browserHeld: false, browserReason: '',
  page: null, drawer: false, float: null, modal: null, notice: '', news: [], unread: ''
}
const listeners = new Set<() => void>()
export const getState = () => state
export function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}
export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const useApp = () => useSyncExternalStore(subscribe, getState)

export const tabOf = (id: string) => state.tabs.find((tab) => tab.id === id)
export const current = () => tabOf(state.active)
function patchTab(id: string, patch: Partial<Tab> | ((tab: Tab) => Partial<Tab>)) {
  set({ tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...(typeof patch === 'function' ? patch(tab) : patch) } : tab)) })
}
const dispatch = (id: string, action: Action) => patchTab(id, (tab) => ({ chat: reducer(tab.chat, action) }))

// ---------- lapisan: menu, dialog, pemberitahuan ----------
export const closeFloat = () => state.float && set({ float: null })
export function openFloat(anchor: Element, render: () => ReactNode, keep = false) {
  set({ float: !keep && state.float?.anchor === anchor ? null : { anchor, render } })
}
let modalKey = 0
export const openModal = (title: string, body: ReactNode, onClose?: () => void) =>
  set({ modal: { key: ++modalKey, title, body, onClose }, float: null })
export function closeModal() {
  const { modal } = state
  if (!modal) return
  set({ modal: null })
  modal.onClose?.()
}
let noticeTimer = 0
export function toast(message: string, ms = 3200) {
  clearTimeout(noticeTimer)
  set({ notice: t(message) })
  noticeTimer = window.setTimeout(() => set({ notice: '' }), ms)
}
function addNews(text: string, level: News['level']) {
  // Extension biasanya mengulang pesan yang sama di setiap sesi; cukup simpan yang terakhir.
  const news = [{ text, level, time: Date.now() }, ...state.news.filter((n) => n.text !== text)].slice(0, 50)
  set({ news, unread: level === 'info' ? state.unread || 'info' : 'warning' })
}
export const fail = (error: unknown) => toast(errorText(error), 7000)
export const openPage = (page: number) => set({ page, float: null, drawer: false })

// ---------- preferensi ----------
const system = matchMedia('(prefers-color-scheme: light)')
export const COLORS = ['#c1a6ff', '#94beff', '#70dbbd', '#ffadb9', '#ffbf83']
const LIGHT_COLORS = ['#7954c7', '#2d65c5', '#14745e', '#b23965', '#ac5818']
export const isLight = () => state.prefs.theme === 'light' || (state.prefs.theme === 'system' && system.matches)
export const isStill = () => !state.prefs.motion || matchMedia('(prefers-reduced-motion: reduce)').matches

function applyPrefs() {
  const { prefs } = state
  const { classList, style } = document.body
  classList.toggle('light', isLight())
  classList.toggle('still', !prefs.motion)
  classList.toggle('plain', !prefs.art)
  classList.toggle('scenic', sceneOf(prefs.scene) !== 'pegunungan')
  style.setProperty('--view', thumbnail(prefs.scene, isLight()))
  classList.toggle('dense', prefs.dense)
  classList.toggle('narrow', prefs.narrow)
  style.setProperty('--accent', (isLight() ? LIGHT_COLORS : COLORS)[prefs.accent] ?? COLORS[0])
  style.setProperty('--font', `${prefs.font}px`)
  style.setProperty('--width', `${prefs.width}px`)
  document.documentElement.lang = prefs.lang
  setLanguage(prefs.lang)
}
system.addEventListener('change', () => {
  applyPrefs()
  set({})
})
export function setPrefs(patch: Partial<Prefs>) {
  state = { ...state, prefs: { ...state.prefs, ...patch } }
  applyPrefs()
  set({})
  void api.savePrefs(state.prefs).catch(fail)
}
export function setRules(patch: Partial<Rules>) {
  set({ rules: { ...state.rules, ...patch } })
  return api.saveRules(state.rules).catch(fail)
}
export const setMode = (mode: Mode) => setRules({ mode })

// ---------- notifikasi ----------
export const ALERTS = [tr('Pi selesai'), tr('Pi butuh izin'), tr('Tugas gagal')]
function beep() {
  try {
    const audio = new AudioContext()
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    tone.frequency.value = 740
    gain.gain.value = 0.07
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2)
    tone.connect(gain).connect(audio.destination)
    tone.start()
    tone.stop(audio.currentTime + 0.24)
    tone.onended = () => void audio.close()
  } catch {
    // Tanpa perangkat suara, pemberitahuannya tetap tampil.
  }
}
/** Tampilkan di dalam aplikasi bila jendelanya sedang dilihat, selain itu lewat desktop. */
export function alertUser(kind: number, body: string, desktop = !document.hasFocus()) {
  if (!state.prefs.alerts[kind]) return false
  if (state.prefs.alerts[3]) beep()
  const title = t(ALERTS[kind])
  if (desktop) void api.notify(title, body).catch(() => toast(`${title} · ${body}`))
  else toast(`${title} · ${body}`)
  return true
}

// ---------- tab ----------
export const hasMessages = (tab: Tab) => tab.chat.messages.length > 0 || !!tab.chat.draft || tab.chat.running || tab.pending !== null
export const isBusy = (tab: Tab) => tab.chat.running || tab.pending !== null
const sessionOf = (now: Json): string | null => (now.sessionFile ? slashed(now.sessionFile) : null)
const isBlank = (tab?: Tab) => !!tab && !tab.session && !hasMessages(tab)
export function titleOf(tab: Tab) {
  if (tab.name) return tab.name
  const saved = tab.session && state.sessions.find((s) => s.path === tab.session)?.title
  if (saved) return saved
  const first = tab.chat.messages.find((m) => m.role === 'user')
  return (first && detach(textOf(first.content)).text.slice(0, 68)) || (tab.session ? t('Percakapan') : t('Percakapan baru'))
}
export const projectName = (cwd: string) => state.projects.find((p) => p.path === cwd)?.name ?? folderName(cwd)
export const shortPath = (path: string) => {
  const home = state.info?.home
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
}
export const modelKey = (m: Json) => `${m.provider}/${m.id}`
export const modelName = (m: Json) => m.name || m.id

let generation = 1
const makeTab = (cwd: string, session: string | null = null, draft = ''): Tab => ({
  id: crypto.randomUUID(), cwd, session, chat: emptyChat, ready: false, pending: null, model: null, picked: {}, level: 'off',
  levels: [], commands: [], stats: null, branch: null, draft, attachments: [], unseen: false, generation: 0, asked: false, used: false
})

const starting = new Map<string, Promise<void>>()
/** Jalankan (atau jalankan ulang) proses pi milik tab. */
function start(id: string): Promise<void> {
  const running = starting.get(id)
  if (running) return running
  const work = (async () => {
    const tab = tabOf(id)
    if (!tab?.cwd || !state.info?.piFound) return
    patchTab(id, { ready: false, asked: false, used: false, generation, chat: { ...tab.chat, exit: null } })
    try {
      await api.openTab(id, tab.cwd, tab.session)
      const { model, level } = tabOf(id)?.picked ?? {}
      if (!tab.session) {
        // Modelnya bisa saja sudah dihapus; pi tetap memakai model bawaan.
        if (model) await api.command(id, { type: 'set_model', provider: model.provider, modelId: model.id }).catch(() => {})
        if (level) await api.command(id, { type: 'set_thinking_level', level }).catch(() => {})
      }
      await load(id)
    } catch (e) {
      dispatch(id, { type: 'records', records: [{ type: 'gui_exit', message: errorText(e) }] })
      patchTab(id, { pending: null })
    }
  })().finally(() => starting.delete(id))
  starting.set(id, work)
  return work
}
export const restart = start

async function refresh(id: string) {
  const [now, known] = await Promise.all([
    api.command(id, { type: 'get_state' }),
    api.command(id, { type: 'get_available_thinking_levels' }).catch(() => null) // belum ada sebelum pi 0.81
  ])
  patchTab(id, (tab) => ({
    model: now.model ?? null,
    level: now.thinkingLevel,
    levels: known?.levels ?? (now.model?.reasoning ? ['off', 'minimal', 'low', 'medium', 'high'] : ['off']),
    name: now.sessionName,
    session: hasMessages(tab) ? sessionOf(now) : tab.session
  }))
  return now
}
const refreshStats = async (id: string) => patchTab(id, { stats: await api.command(id, { type: 'get_session_stats' }) })
export const refreshBranch = (id: string) => {
  const cwd = tabOf(id)?.cwd
  if (cwd) void api.gitBranch(cwd).then((branch) => patchTab(id, { branch }), () => {})
}

/** Muat ulang semuanya dari pi; dipakai setiap kali sesi atau proses berganti. */
async function load(id: string) {
  const [now, history, available, known] = await Promise.all([
    refresh(id),
    api.command(id, { type: 'get_messages' }),
    api.command(id, { type: 'get_available_models' }),
    api.command(id, { type: 'get_commands' })
  ])
  const chat = fromHistory(history.messages, now.isStreaming)
  set({ models: available.models })
  patchTab(id, { chat, commands: known.commands, ready: true, session: chat.messages.length ? sessionOf(now) : null })
  await refreshStats(id)
}

const stale = (tab: Tab) => tab.generation !== generation && !isBusy(tab)
export const wake = (id: string) => {
  const tab = tabOf(id)
  if (tab && stale(tab)) void start(id)
  refreshBranch(id)
}
let bumpTimer = 0
/** Akun, model, extension, atau berkas pi berubah: proses yang menganggur dijalankan ulang. */
export function reloadPi() {
  generation++
  clearTimeout(bumpTimer)
  bumpTimer = window.setTimeout(() => state.panes.forEach(wake), 250)
}

export const focusComposer = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>('.pane.focus #msg')?.focus())
export function switchTo(id: string) {
  const { panes, active } = state
  set({
    active: id,
    // Tab yang belum terlihat menggantikan sisi yang sedang dipakai.
    panes: panes.includes(id) ? panes : panes.includes(active) ? panes.map((pane) => (pane === active ? id : pane)) : [id], drawer: false, float: null,
    tabs: state.tabs.map((tab) => (tab.id === id && tab.unseen ? { ...tab, unseen: false } : tab)),
    ...(innerWidth <= 800 && { panel: '' as const })
  })
  closeModal()
  wake(id)
  focusComposer()
}
/** Pindahkan ketikan ke sisi lain tanpa menutup menu atau menggeser apa pun. */
export function focusPane(id: string) {
  if (id !== state.active) set({ active: id })
}
/** Tampilkan tab di sisi kanan, berdampingan dengan yang sedang dipakai. */
export function splitWith(id: string) {
  if (!state.panes.includes(id)) {
    const { active, panes } = state
    set({ panes: panes.length > 1 ? panes.map((pane) => (pane === active ? pane : id)) : [active, id] })
  }
  switchTo(id)
}
export function openBeside(session?: Session) {
  const open = session && state.tabs.find((tab) => tab.session === session.path)
  if (open) return splitWith(open.id)
  const tab = session ? makeTab(session.cwd, session.path) : makeTab(current()?.cwd ?? '')
  set({ tabs: [...state.tabs, tab] })
  splitWith(tab.id)
}
export type Side = 'left' | 'right' | 'full'
/** Taruh tab di sisi tertentu. Sisi seberangnya tetap, atau diisi tab yang sedang aktif. */
export function placeTab(id: string, side: Side) {
  if (side === 'full') return switchTo(id)
  const at = side === 'left' ? 0 : 1
  let other = state.panes.length > 1 ? state.panes[1 - at] : state.active
  // Yang ditarik sudah ada di seberang: tukar tempat. Bila hanya itu yang tampil, pasangkan dengan tab di sebelahnya.
  if (other === id) {
    const index = state.tabs.findIndex((tab) => tab.id === id)
    other = state.panes.length > 1 ? state.panes[at] : ((state.tabs[index - 1] ?? state.tabs[index + 1])?.id ?? '')
  }
  if (!other) {
    const blank = makeTab(tabOf(id)?.cwd ?? '')
    set({ tabs: [...state.tabs, blank] })
    other = blank.id
  }
  set({ panes: at ? [other, id] : [id, other] })
  switchTo(id)
  wake(other)
}
export function placeSession(session: Session, side: Side) {
  if (side === 'full') return openSession(session)
  let tab = state.tabs.find((tab) => tab.session === session.path)
  if (!tab) {
    tab = makeTab(session.cwd, session.path)
    set({ tabs: [...state.tabs, tab] })
  }
  placeTab(tab.id, side)
}
/** Tutup satu sisi; tabnya tetap ada. */
export function closePane(id: string) {
  const panes = state.panes.filter((pane) => pane !== id)
  if (!panes.length || panes.length === state.panes.length) return
  set({ panes })
  switchTo(panes[0])
}
function addTab(tab: Tab) {
  // Tab kosong yang sedang dilihat dipakai ulang supaya tidak menumpuk.
  const now = current()
  const replace = isBlank(now) && !now!.draft && !now!.attachments.length ? now! : null
  set({ tabs: replace ? state.tabs.map((old) => (old === replace ? tab : old)) : [...state.tabs, tab] })
  if (replace) void api.closeTab(replace.id).catch(fail)
  switchTo(tab.id)
}
export function newTab(cwd = state.prefs.folder || current()?.cwd || state.projects[0]?.path || '') {
  const now = current()
  if (now && isBlank(now) && !now.draft && now.cwd === cwd) return switchTo(now.id)
  addTab(makeTab(cwd))
}
export function openSession(session: Session) {
  const open = state.tabs.find((tab) => tab.session === session.path)
  if (open) switchTo(open.id)
  else addTab(makeTab(session.cwd, session.path))
}
export function closeTab(id: string) {
  const index = state.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return
  const tabs = state.tabs.filter((tab) => tab.id !== id)
  const panes = state.panes.filter((pane) => pane !== id)
  const next = state.active === id ? (panes[0] ?? tabs[Math.max(0, index - 1)]?.id) : state.active
  void api.closeTab(id).catch(fail)
  set({ tabs, panes })
  if (!next) newTab()
  else if (next !== state.active) switchTo(next)
}
/** Folder hanya bisa diganti sebelum ada pesan; setelah itu dibuka di tab baru. */
export function openFolder(cwd: string) {
  const tab = current()
  if (!tab || !isBlank(tab)) return newTab(cwd)
  if (tab.cwd === cwd) return
  patchTab(tab.id, { cwd, generation: 0, branch: null, ready: false })
  wake(tab.id)
  focusComposer()
}
export async function addProject(name: string | null, path: string) {
  const projects = await api.addProject(name, path)
  const before = state.projects.length
  set({ projects })
  if (projects.length === before) throw new Error(tr('Folder ini sudah terdaftar.'))
  if (!state.prefs.folder) setPrefs({ folder: projects.at(-1)!.path })
  return projects.at(-1)!
}

export const setDraft = (draft: string, id = state.active) => patchTab(id, { draft })
export function fillDraft(draft: string) {
  setDraft(draft)
  focusComposer()
}
export const addAttachments = (added: Attachment[], id = state.active) =>
  patchTab(id, (tab) => ({ attachments: [...tab.attachments, ...added] }))
/** Bagian kode dari editor. Dengan `request`, langsung dikirim bila kotak pesannya kosong. */
export function askAbout(code: Attachment & { kind: 'code' }, request = '') {
  const tab = current()
  if (!tab) return
  const free = !tab.draft.trim() && !tab.attachments.length
  addAttachments([code], tab.id)
  if (request && free) {
    setDraft(request, tab.id)
    void send(tab.id)
  } else focusComposer()
}
export const removeAttachment = (index: number, id = state.active) =>
  patchTab(id, (tab) => ({ attachments: tab.attachments.filter((_, i) => i !== index) }))

export async function pickModel(model: Json, id = state.active) {
  patchTab(id, (tab) => ({ model, picked: { ...tab.picked, model } }))
  try {
    await api.command(id, { type: 'set_model', provider: model.provider, modelId: model.id })
    await refresh(id)
    await refreshStats(id)
  } catch (e) {
    fail(e)
  }
}
export async function pickLevel(level: string, id = state.active) {
  patchTab(id, (tab) => ({ level, picked: { ...tab.picked, level } }))
  await api.command(id, { type: 'set_thinking_level', level }).then(() => refresh(id)).catch(fail)
}

export async function compact(id: string, customInstructions = '') {
  if (!tabOf(id)?.ready) return
  try {
    await api.command(id, { type: 'compact', ...(customInstructions && { customInstructions }) })
    await load(id)
  } catch (e) {
    fail(e)
  }
}
export async function send(id = state.active) {
  const tab = tabOf(id)
  if (!tab) return
  const text = tab.draft.trim()
  const { attachments } = tab
  if ((!text && !attachments.length) || !tab.cwd) return void focusComposer()
  if (text === '/new') {
    setDraft('', id)
    return newTab(tab.cwd)
  }
  if (tab.pending !== null) return
  patchTab(id, { draft: '', attachments: [] })
  if (/^\/compact(\s|$)/.test(text)) return compact(id, text.slice(8).trim())
  const message = attach(text, attachments.flatMap((a) => (a.kind === 'file' ? [a.path] : [])), attachments.filter((a) => a.kind === 'code'))
  const images = attachments.flatMap((a) => (a.kind === 'image' ? [{ type: 'image', data: a.data, mimeType: a.mimeType }] : []))
  if (!tab.chat.running) patchTab(id, { pending: text || attachments.map((a) => a.name).join(' · ') })
  try {
    if (!tab.ready) await start(id)
    const now = tabOf(id)
    if (!now) return
    if (!now.ready) throw new Error(now.chat.exit ?? tr('pi tidak sedang berjalan'))
    patchTab(id, { used: true, asked: now.commands.some((c) => c.source === 'extension' && `${text} `.startsWith(`/${c.name} `)) })
    // pi sebelum 0.99 menjawab tanpa `disposition`.
    const reply = await api.command(id, { type: 'prompt', message, ...(images.length && { images }), streamingBehavior: 'steer' })
    if (reply?.disposition === 'handled') patchTab(id, { pending: null })
    // Tanpa keterangan itu, anggap sudah ditangani extension bila Pi tidak kunjung mulai bekerja.
    else if (!reply?.disposition) setTimeout(() => patchTab(id, (now) => (now.chat.running ? {} : { pending: null })), 2000)
  } catch (e) {
    patchTab(id, (now) => ({ pending: null, draft: now.draft || text, attachments: now.attachments.length ? now.attachments : attachments }))
    fail(e)
  }
}

export function respond(id: string, request: string, answer: Json, decision?: Decision) {
  dispatch(id, { type: 'answered', id: request, decision })
  void api.respondUi(id, { id: request, ...answer }).catch(fail)
}
export const decide = (id: string, request: string, allow: boolean) =>
  respond(id, request, { value: allow ? 'allow' : 'deny' }, allow ? 'once' : 'rejected')

/** Izinkan panggilan ini dan semua yang berikutnya di situs yang sama, sampai aplikasi ditutup. */
export const trustSite = (id: string, request: string, site: string) =>
  void api.browserTrust(site).then(() => decide(id, request, true), fail)

export async function stop(id = state.active) {
  const tab = tabOf(id)
  if (!tab?.ready) return
  try {
    const queued = await api.command(id, { type: 'clear_queue' }).catch(() => ({ steering: [], followUp: [] })) // belum ada sebelum pi 0.84.4
    const rest = [...queued.steering, ...queued.followUp].join('\n\n')
    if (rest) patchTab(id, (now) => ({ draft: now.draft ? `${rest}\n\n${now.draft}` : rest }))
    const aborting = api.command(id, { type: 'abort' })
    // pi menunggu jawaban izin, jadi tolak yang masih menggantung.
    for (const approval of tabOf(id)?.chat.approvals ?? []) decide(id, approval.id, false)
    await aborting
  } catch (e) {
    fail(e)
  }
}

// ---------- percakapan tersimpan ----------
export const refreshSessions = () => api.sessions().then((sessions) => set({ sessions }), fail)
export async function removeSessions(paths: string[]) {
  for (const tab of state.tabs.filter((t) => t.session && paths.includes(t.session))) closeTab(tab.id)
  await api.deleteSessions(paths)
  await refreshSessions()
}
export async function renameSession(session: Session, name: string) {
  const open = state.tabs.find((tab) => tab.session === session.path && tab.ready)
  if (open) {
    await api.command(open.id, { type: 'set_session_name', name })
    patchTab(open.id, { name })
  } else await api.renameSession(session.path, name)
  await refreshSessions()
}
export const refreshPrompts = () => api.prompts().then((prompts) => set({ prompts }), fail)
export const refreshDefaults = () => api.defaults().then((defaults) => set({ defaults }), () => {})

// ---------- event dari pi ----------
function onRecord(id: string, record: Json) {
  const tab = tabOf(id)
  if (!tab) return
  const visible = state.panes.includes(id) && document.hasFocus()
  switch (record.type) {
    case 'extension_ui_request':
      if (record.method === 'notify') {
        // Banyak extension menyapa setiap sesi dimulai, jadi pesannya masuk ke lonceng.
        // Yang tetap muncul: error, peringatan selagi bekerja, dan jawaban perintah yang diketik pengguna.
        const level: News['level'] = ['warning', 'error'].includes(record.notifyType) ? record.notifyType : 'info'
        addNews(record.message, level)
        return level === 'error' || (level === 'warning' ? tab.used : tab.asked) ? toast(record.message, 5000) : undefined
      }
      if (record.method === 'set_editor_text') return setDraft(record.text, id)
      if (!visible && ['select', 'confirm', 'input', 'editor'].includes(record.method)) alertUser(1, titleOf(tab))
      break
    case 'extension_error':
      addNews(`${t('Extension bermasalah')}: ${record.error}`, 'error')
      return toast(`${t('Extension bermasalah')}: ${record.error}`, 7000)
    case 'gui_approval':
      if (!visible) alertUser(1, titleOf(tab))
      break
    case 'gui_exit':
      patchTab(id, { ready: false, pending: null })
      break
    case 'thinking_level_changed':
      patchTab(id, { level: record.level })
      break
    case 'message_end':
      if (record.message.role === 'user') patchTab(id, { pending: null })
      break
    case 'agent_start':
      // Berkas percakapan baru dibuat pi saat pesan pertama diterima.
      void refresh(id).then(refreshSessions, () => {})
      break
    case 'compaction_end':
      if (record.errorMessage) toast(record.errorMessage, 7000)
      void refreshStats(id).catch(() => {})
      break
    case 'agent_settled': {
      const last = tab.chat.messages.findLast((m) => m.role === 'assistant')
      patchTab(id, { pending: null, unseen: !state.panes.includes(id) })
      if (last?.stopReason === 'error') alertUser(2, titleOf(tab))
      else if (last?.stopReason !== 'aborted' && !visible) alertUser(0, titleOf(tab))
      void Promise.all([refresh(id), refreshStats(id)]).catch(() => {})
      void refreshSessions()
      refreshBranch(id)
      if (state.panes.includes(id)) setTimeout(() => wake(id))
    }
  }
}

let queue: [string, Json][] = []
let flushTimer = 0
/** Jeda antarpembaruan, mengikuti lamanya menggambar: komputer lambat tidak dibanjiri. */
let pace = 16
/** Record datang per token; gabungkan per frame supaya tampilan tetap mulus. */
function flush() {
  flushTimer = 0
  const records = queue
  queue = []
  const from = performance.now()
  setTimeout(() => (pace = Math.min(120, Math.max(16, (performance.now() - from) * 1.5))))
  const grouped = new Map<string, Json[]>()
  for (const [id, record] of records) grouped.set(id, [...(grouped.get(id) ?? []), record])
  set({
    tabs: state.tabs.map((tab) =>
      grouped.has(tab.id) ? { ...tab, chat: reducer(tab.chat, { type: 'records', records: grouped.get(tab.id)! }) } : tab
    )
  })
  for (const [id, record] of records) if (record.type !== 'message_update') onRecord(id, record)
}

// ---------- mulai ----------
let saved = ''
let saveTimer = 0
function saveTabs() {
  // Tidak ditunda ulang di setiap perubahan: selagi Pi menjawab, perubahan datang terus tanpa jeda.
  saveTimer ||= window.setTimeout(() => {
    saveTimer = 0
    const tabs = state.tabs.map(({ cwd, session, draft }) => ({ cwd, session, draft }))
    const active = Math.max(0, state.tabs.findIndex((tab) => tab.id === state.active))
    const panes = state.panes.length > 1 ? state.panes.map((id) => state.tabs.findIndex((tab) => tab.id === id)) : []
    const text = JSON.stringify([tabs, active, panes])
    if (text === saved) return
    saved = text
    void api.saveTabs(tabs, active, panes).catch(fail)
  }, 250)
}

export async function boot() {
  await Promise.all([
    api.onRecord((tab, record) => {
      queue.push([tab, record])
      // setTimeout, bukan requestAnimationFrame: tetap jalan saat jendela diminimalkan.
      flushTimer ||= window.setTimeout(flush, pace)
    }),
    api.onDownload(({ path, error }) => toast(error ? t(error) : `${t('Tersimpan di')} ${shortPath(path!)}`, 7000))
  ])
  const info = await api.info()
  document.body.classList.toggle('cpu', info.software)
  const prefs: Prefs = { ...defaults, ...info.prefs }
  state = { ...state, info, prefs, projects: info.projects, rules: { mode: info.mode, allow: info.allow, deny: info.deny } }
  applyPrefs()
  const tabs = prefs.reopen ? info.tabs.map((tab) => makeTab(tab.cwd, tab.session, tab.draft)) : []
  const panes = [...new Set(info.panes)].flatMap((i) => tabs[i]?.id ?? [])
  set({ tabs, panes: panes.length === 2 ? panes : [] })
  if (tabs.length) {
    const active = (tabs[info.active] ?? tabs[0]).id
    // Bila catatannya tidak cocok, kembali ke satu layar.
    if (!panes.includes(active)) set({ panes: [] })
    switchTo(active)
    state.panes.forEach(wake)
  }
  else newTab()
  listeners.add(saveTabs)
  if (info.crashed !== null) toast(info.crashed ? `${t('Pi Desktop sebelumnya berhenti mendadak. Catatannya:')} ${shortPath(info.crashed)}` : t('Tampilannya berhenti mendadak dan sudah dimuat ulang.'), 15000)
  void refreshSessions()
  void refreshPrompts()
  void refreshDefaults()
  addEventListener('focus', () => refreshBranch(state.active))
}
