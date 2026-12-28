import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export type Json = Record<string, any>
export type Mode = 'ask' | 'edits' | 'auto'
export type Verdict = 'denied' | 'allowed' | 'edits' | 'auto' | 'query' | 'empty'

export interface Rules {
  mode: Mode
  allow: string[]
  deny: string[]
}
export interface Project {
  name: string
  path: string
}
/** Tombol yang ditekan di dalam halaman, tetapi milik panelnya. */
export type BrowserKey = 'address' | 'new' | 'close' | 'next' | 'previous'
export interface BrowserPage {
  url: string
  title: string
  loading: boolean
  back: boolean
  forward: boolean
  /** Ditahan karena sertifikatnya tidak dikenal. */
  blocked?: Blocked
  /** Dibuka dengan izin pengguna walau sertifikatnya tidak dikenal. */
  excepted?: boolean
}
export interface Blocked {
  site: string
  reasons: string[]
  fingerprint: string
  /** Alamat di jaringan sendiri. */
  local: boolean
  /** Situs ini pernah diizinkan, dengan sertifikat lain. */
  changed: boolean
}
export type FileKind = 'web' | 'image' | 'docx' | 'sheet' | 'office' | 'markdown' | 'text' | 'unknown'
export interface FileInfo {
  path: string
  name: string
  url: string
  kind: FileKind
  size: number
  modified: number
  /** Dari jalur seperti `app.ts:20`. */
  line?: number | null
}
export interface Entry {
  name: string
  path: string
  folder: boolean
}
export interface Sheet {
  names: string[]
  rows: string[][]
  total: number
  columns: number
}
export interface SavedTab {
  cwd: string
  session: string | null
  draft: string
}
export interface Info extends Rules {
  prefs: Json | null
  projects: Project[]
  tabs: SavedTab[]
  active: number
  panes: number[]
  piFound: boolean
  /** Jalur catatan crash; kosong bila hanya tampilannya yang dimuat ulang. */
  crashed: string | null
  userName: string
  /** Digambar CPU, tanpa GPU. */
  software: boolean
  home: string
}
export interface Session {
  path: string
  title: string
  cwd: string
  modified: number
}
export type Attachment =
  | { kind: 'image'; name: string; mimeType: string; data: string }
  | { kind: 'file'; name: string; path: string }
  /** Bagian yang dipilih di editor. `lines` seperti `3-7`. */
  | { kind: 'code'; name: string; path: string; lines: string; text: string }
export interface Provider {
  id: string
  name: string
  apiKey: boolean
  oauth: boolean
  stored: boolean
  connected: boolean
}
export interface CustomModel {
  id: string
  reasoning: string
  vision: boolean
  contextWindow: number | null
  maxTokens: number | null
}
export interface FoundModel {
  id: string
  contextWindow: number | null
  maxTokens: number | null
}
export interface CustomProvider {
  id: string
  api: string
  baseUrl: string
  hasKey: boolean
  models: CustomModel[]
}
export interface CustomDraft {
  original: string | null
  id: string
  api: string
  ollama: boolean
  baseUrl: string
  apiKey: string | null
  models: CustomModel[]
}
export interface Prompt {
  name: string
  text: string
}
export interface Resources {
  packages: { source: string; installed: boolean }[]
  items: { kind: 'extensions' | 'skills'; path: string; name: string; enabled: boolean; package: string | null }[]
}
export interface McpServer {
  name: string
  address: string
  enabled: boolean
}
export interface UsageEntry {
  time: string
  model: string
  cwd: string
  tokens: number
  cost: number
}
export interface Defaults {
  provider: string | null
  model: string | null
  level: string | null
}

export const api = {
  info: () => invoke<Info>('info'),
  savePrefs: (prefs: Json) => invoke<void>('save_prefs', { prefs }),
  saveRules: (rules: Rules) => invoke<void>('save_rules', { rules }),
  previewRule: (text: string) => invoke<Verdict>('preview_rule', { text }),
  saveTabs: (tabs: SavedTab[], active: number, panes: number[]) => invoke<void>('save_tabs', { tabs, active, panes }),

  chooseFolder: () => invoke<string | null>('choose_folder'),
  attachPaths: (paths: string[]) => invoke<Attachment[]>('attach_paths', { paths }),
  chooseFiles: () => invoke<Attachment[]>('choose_files'),
  addProject: (name: string | null, path: string) => invoke<Project[]>('add_project', { name, path }),
  removeProject: (path: string) => invoke<Project[]>('remove_project', { path }),
  gitBranch: (cwd: string) => invoke<string | null>('git_branch', { cwd }),
  browserGo: (tab: string, url: string) => invoke<void>('browser_go', { tab, url }),
  browserDo: (tab: string, action: 'back' | 'forward' | 'reload' | 'stop' | 'focus' | 'inspect' | 'close') => invoke<void>('browser_do', { tab, action }),
  browserPlace: (tab: string | null, area: number[] | null) => invoke<void>('browser_place', { tab, area }),
  browserPicture: (tab: string) => invoke<string>('browser_picture', { tab }),
  browserForget: () => invoke<void>('browser_forget'),
  browserHold: (held: boolean, ended = false) => invoke<void>('browser_hold', { held, ended }),
  /** Izinkan sertifikat yang sidik jarinya dilihat pengguna, atau cabut izinnya (null). */
  browserCertificate: (tab: string, fingerprint: string | null) => invoke<void>('browser_certificate', { tab, fingerprint }),
  browserTrust: (site: string) => invoke<void>('browser_trust', { site }),
  fileInfo: (path: string, cwd = '') => invoke<FileInfo>('file_info', { path, cwd }),
  chooseFile: (cwd: string) => invoke<string | null>('choose_file', { cwd }),
  fileBytes: (path: string) => invoke<ArrayBuffer>('file_bytes', { path }),
  fileText: (path: string) => invoke<{ text: string; cut: boolean; broken: boolean }>('file_text', { path }),
  /** `null` bila isi di komputer bukan lagi `before`. */
  fileSave: (path: string, before: string, text: string) => invoke<FileInfo | null>('file_save', { path, before, text }),
  fileCommitted: (path: string) => invoke<string | null>('file_committed', { path }),
  folderList: (path: string) => invoke<Entry[]>('folder_list', { path }),
  projectFiles: (cwd: string) => invoke<string[]>('project_files', { cwd }),
  openCode: (path: string, line: number) => invoke<void>('open_code', { path, line }),
  fileSheet: (path: string, sheet: number) => invoke<Sheet>('file_sheet', { path, sheet }),
  fileOffice: (path: string) => invoke<string | null>('file_office', { path }),
  openFile: (path: string) => invoke<void>('open_file', { path }),
  openTerminal: (id: string, cwd: string, cols: number, rows: number) => invoke<void>('open_terminal', { id, cwd, cols, rows }),
  writeTerminal: (id: string, text: string) => invoke<void>('write_terminal', { id, text }),
  resizeTerminal: (id: string, cols: number, rows: number) => invoke<void>('resize_terminal', { id, cols, rows }),
  drawnTerminal: (id: string, size: number) => invoke<void>('drawn_terminal', { id, size }),
  closeTerminal: (id: string) => invoke<void>('close_terminal', { id }),

  openTab: (tab: string, cwd: string, session: string | null) => invoke<void>('open_tab', { tab, cwd, session }),
  closeTab: (tab: string) => invoke<void>('close_tab', { tab }),
  command: <T = any>(tab: string, command: Json) => invoke<T>('command', { tab, command }),
  respondUi: (tab: string, response: Json) => invoke<void>('respond_ui', { tab, response }),

  sessions: () => invoke<Session[]>('list_sessions'),
  searchSessions: (query: string) => invoke<string[]>('search_sessions', { query }),
  deleteSessions: (paths: string[]) => invoke<void>('delete_sessions', { paths }),
  renameSession: (path: string, name: string) => invoke<void>('rename_session', { path, name }),
  exportSessions: () => invoke<string | null>('export_sessions'),
  sessionFolder: () => invoke<string>('session_folder'),
  usage: (since: number) => invoke<UsageEntry[]>('usage', { since }),

  instructions: (project: string | null) => invoke<{ path: string; name: string; text: string }>('instructions', { project }),
  saveInstructions: (project: string | null, before: string, text: string) =>
    invoke<void>('save_instructions', { project, before, text }),
  prompts: () => invoke<Prompt[]>('prompts'),
  savePrompt: (original: string | null, name: string, text: string) => invoke<void>('save_prompt', { original, name, text }),
  deletePrompt: (name: string) => invoke<void>('delete_prompt', { name }),
  resources: () => invoke<Resources>('resources'),
  toggleResource: (path: string, on: boolean) => invoke<void>('toggle_resource', { path, on }),
  installPackage: (source: string) => invoke<void>('install_package', { source }),
  removePackage: (source: string) => invoke<void>('remove_package', { source }),
  mcpServers: () => invoke<McpServer[]>('mcp_servers'),
  mcpStatus: () => invoke<Json[]>('mcp_status'),
  mcpAdd: (name: string, target: string, tokenEnv: string) => invoke<void>('mcp_add', { name, target, tokenEnv }),
  mcpRemove: (name: string) => invoke<void>('mcp_remove', { name }),
  mcpEnable: (name: string, enabled: boolean) => invoke<void>('mcp_enable', { name, enabled }),
  mcpLogin: (name: string) => invoke<void>('mcp_login', { name }),
  trustedFolders: () => invoke<string[]>('trusted_folders'),
  trustFolder: (path: string, on: boolean) => invoke<void>('trust_folder', { path, on }),

  defaults: () => invoke<Defaults>('defaults'),
  setDefaultModel: (provider: string, model: string) => invoke<void>('set_default_model', { provider, model }),
  setDefaultLevel: (level: string) => invoke<void>('set_default_level', { level }),
  providers: () => invoke<Provider[]>('providers'),
  login: (provider: string, kind: 'api_key' | 'oauth') => invoke<void>('login', { provider, kind }),
  answerLogin: (id: string, value: string) => invoke<void>('answer_login', { id, value }),
  cancelLogin: () => invoke<void>('cancel_login'),
  logout: (provider: string) => invoke<void>('logout', { provider }),
  customList: () => invoke<CustomProvider[]>('custom_list'),
  customSave: (draft: CustomDraft) => invoke<string>('custom_save', { draft }),
  customDelete: (id: string) => invoke<void>('custom_delete', { id }),
  customProbe: (baseUrl: string, apiKey: string | null, stored: string | null) =>
    invoke<{ baseUrl: string; models: FoundModel[] }>('custom_probe', { baseUrl, apiKey, stored }),

  notify: (title: string, body: string) => invoke<void>('notify', { title, body }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  piVersion: () => invoke<string>('pi_version'),
  latestPiVersion: () => invoke<string>('latest_pi_version'),
  updatePi: () => invoke<void>('update_pi'),

  onRecord: (cb: (tab: string, record: Json) => void) =>
    listen<{ tab: string; record: Json }>('pi-record', (e) => cb(e.payload.tab, e.payload.record)),
  onTerminal: (cb: (id: string, text: string, size: number) => void) =>
    listen<{ id: string; text: string; size: number }>('terminal', (e) => cb(e.payload.id, e.payload.text, e.payload.size)),
  onTerminalExit: (cb: (id: string, code: number) => void) =>
    listen<{ id: string; code: number }>('terminal-exit', (e) => cb(e.payload.id, e.payload.code)),
  onBrowser: (cb: (page: BrowserPage & { tab: string }) => void) => listen<BrowserPage & { tab: string }>('browser', (e) => cb(e.payload)),
  onBrowserTab: (cb: (tab: string, front: boolean, opener?: string) => void) =>
    listen<{ tab: string; front: boolean; opener?: string }>('browser-tab', (e) => cb(e.payload.tab, e.payload.front, e.payload.opener)),
  onBrowserFront: (cb: (tab: string) => void) => listen<{ tab: string }>('browser-front', (e) => cb(e.payload.tab)),
  onBrowserClose: (cb: (tab: string) => void) => listen<{ tab: string }>('browser-close', (e) => cb(e.payload.tab)),
  onBrowserFile: (cb: (path: string) => void) => listen<{ path: string }>('browser-file', (e) => cb(e.payload.path)),
  onBrowserPi: (cb: (now: { tab: string; busy: boolean; held?: boolean; reason?: string }) => void) => listen<{ tab: string; busy: boolean; held?: boolean; reason?: string }>('browser-pi', (e) => cb(e.payload)),
  onBrowserKey: (cb: (key: BrowserKey) => void) => listen<BrowserKey>('browser-key', (e) => cb(e.payload)),
  onDownload: (cb: (done: { path?: string; error?: string }) => void) =>
    listen<{ path?: string; error?: string }>('browser-download', (e) => cb(e.payload)),
  onAuth: (cb: (message: Json) => void) => listen<Json>('pi-auth', (e) => cb(e.payload))
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
/** Jalur Windows dari pi ditulis dengan `\\`; di aplikasi ini semuanya memakai `/`. */
export const slashed = (path: string) => (/^([a-z]:|\\)\\/i.test(path) ? path.replaceAll('\\', '/') : path)
export const folderName = (path: string) => path.split('/').filter(Boolean).pop() ?? path
