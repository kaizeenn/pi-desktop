// Isi panel kanan: tab situs dan tab file.
import { api, type BrowserKey, type BrowserPage, type FileInfo } from './api'
import { t } from './i18n'
import { draftPaths, markUnsaved } from './drafts'
import { askSave } from './Files'
import { alertUser, isBusy, subscribe, current, fail, focusComposer, getState, NO_PAGE, set, setPrefs, type BrowserTab } from './store'

export const activeView = () => getState().browserTabs.find((tab) => tab.id === getState().browserTab)
export const isBlank = (tab?: BrowserTab) => !!tab && tab.web && !tab.file && !tab.page.url && !tab.page.loading
/** Tab situs yang masih menampilkan file asalnya, belum berpindah lewat tautan. */
export const fileOf = (tab?: BrowserTab): FileInfo | undefined => {
  const file = tab?.file
  if (!file || !tab.web) return file
  return !tab.page.url || tab.page.url.split('#')[0] === file.url ? file : undefined
}

let next = 1
const patch = (id: string, change: Partial<BrowserTab>) =>
  set({ browserTabs: getState().browserTabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)) })
/** Tab baru, atau tab kosong yang sedang aktif. */
function place(tab: Omit<BrowserTab, 'id' | 'page'>) {
  const now = activeView()
  const id = isBlank(now) ? now!.id : `w${next++}`
  const made = { page: NO_PAGE, ...tab, id }
  const { browserTabs } = getState()
  set({
    browserOpen: true, browserTab: id,
    browserTabs: isBlank(now) ? browserTabs.map((x) => (x.id === id ? made : x)) : [...browserTabs, made]
  })
  return id
}
export const switchView = (id: string) => set({ browserTab: id, browserOpen: true })
/** Kursor ke kolom alamat setelah panelnya digambar. */
export const focusAddress = () => setTimeout(() => document.getElementById('address')?.focus())
export function newView() {
  place({ web: true })
  focusAddress()
}
export function closeView(id: string, sure = false) {
  const { browserTabs, browserTab, unsaved } = getState()
  const at = browserTabs.findIndex((tab) => tab.id === id)
  if (at < 0) return
  const rest = browserTabs.filter((tab) => tab.id !== id)
  const path = browserTabs[at].file?.path
  // Editornya milik file, bukan milik tab.
  if (path && !rest.some((tab) => tab.file?.path === path && !tab.web)) {
    if (!sure && unsaved.includes(path)) return switchView(id), askSave(id, path)
    void import('./Editor').then((editor) => editor.dropFile(path))
  }
  void api.browserDo(id, 'close').catch(fail)
  set({ browserTabs: rest, browserTab: browserTab === id ? ((rest.find((tab) => tab.id === browserTabs[at].opener) ?? rest[Math.min(at, rest.length - 1)])?.id ?? '') : browserTab, ...(!rest.length && { browserOpen: false }) })
  if (!rest.length) focusComposer()
}
export function stepView(by: number) {
  const { browserTabs, browserTab } = getState()
  if (!browserTabs.length) return
  const at = browserTabs.findIndex((tab) => tab.id === browserTab)
  switchView(browserTabs[(at + by + browserTabs.length) % browserTabs.length].id)
}
export function toggleBrowser() {
  const { browserOpen, browserTabs } = getState()
  if (browserOpen) {
    set({ browserOpen: false })
    focusComposer()
  } else if (browserTabs.length) set({ browserOpen: true })
  else newView()
}

const isPath = (text: string) => /^(\/|~\/|file:\/\/|[a-z]:[\\/])/i.test(text)
/** Kata biasa dicari; yang mirip alamat langsung dibuka. */
export const addressOf = (text: string) => {
  const typed = text.trim()
  const address = /^[a-z]+:\/\//i.test(typed) || (!/\s/.test(typed) && /^(localhost|\[[\da-f:]+\]|[^/?#]+\.[^/?#]+|[^/?#:]+:\d+)([:/?#]|$)/i.test(typed))
  return address ? typed : `https://duckduckgo.com/?q=${encodeURIComponent(typed)}`
}
/** Dari kolom alamat: situs dibuka di tab yang sama, file di tabnya sendiri. */
export function visit(text: string) {
  const typed = text.trim()
  if (isPath(typed)) return openFile(typed)
  const now = activeView()
  const id = now?.web ? now.id : place({ web: true })
  patch(id, { file: undefined })
  return api.browserGo(id, addressOf(typed)).catch(fail)
}
/** Dari tautan: tab yang sudah membuka alamat ini dipakai lagi. */
export function openBrowser(url: string) {
  const same = (a: string) => a.replace(/\/$/, '') === url.replace(/\/$/, '')
  const open = getState().browserTabs.find((tab) => same(tab.page.url))
  if (open) return switchView(open.id)
  void api.browserGo(place({ web: true }), url).catch(fail)
}
/** Situs di komputer sendiri dibuka di sini, sisanya di browser komputer. */
export const openLink = (url: string) =>
  /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(url) ? openBrowser(url) : void api.openUrl(url).catch(fail)

export async function openFile(path: string, cwd = current()?.cwd) {
  try {
    const file = await api.fileInfo(path, cwd)
    const open = getState().browserTabs.find((tab) => fileOf(tab)?.path === file.path)
    const goto = file.line ? { line: file.line } : undefined
    if (open) {
      switchView(open.id)
      // Nomor baris hanya ada artinya di editor.
      if (goto && !open.web) patch(open.id, { goto, ...(file.kind === 'markdown' && { edit: true }) })
      return reloadView(open.id)
    }
    const web = file.kind === 'web'
    const id = place({ web, file, goto, edit: file.kind === 'markdown' && !!goto })
    if (web) await api.browserGo(id, file.url)
    else if (file.kind === 'office') await convert(id, file)
  } catch (e) {
    fail(e)
  }
}
/** HTML, SVG, dan CSV punya tab editor sendiri, supaya hasilnya bisa dilihat di tab lain. */
export const editable = (file?: FileInfo) => !!file?.path && /\.(x?html?|svg|[ct]sv)$/i.test(file.name)
export function editFile(file: FileInfo) {
  const open = getState().browserTabs.find((tab) => tab.edit && tab.file?.path === file.path)
  if (open) return switchView(open.id)
  place({ web: false, edit: true, file, opener: getState().browserTab })
}
export const setEditing = (id: string, edit: boolean) => patch(id, { edit })
/** Ctrl+S menyimpan file yang tampil, walau kursornya sedang di kotak pesan. */
export function saveShown() {
  const path = getState().browserOpen && activeView()?.file?.path
  if (path && getState().unsaved.includes(path)) void import('./Editor').then((editor) => editor.saveFile(path))
}
/** Editan yang belum disimpan saat aplikasi ditutup dibuka lagi. */
export async function restoreDrafts() {
  for (const path of draftPaths()) {
    const file = await api.fileInfo(path).catch((): FileInfo => ({ path, name: path.split('/').pop()!, url: '', kind: 'text', size: 0, modified: 0 }))
    markUnsaved(path, true)
    editFile(file)
  }
}
export function openImage(name: string, image: string) {
  const open = getState().browserTabs.find((tab) => tab.image === image)
  if (open) return switchView(open.id)
  place({ web: false, image, file: { path: '', name, url: '', kind: 'image', size: 0, modified: 0 } })
}
/** Tanpa LibreOffice tabnya tetap digambar Preview.tsx, yang menjelaskan keadaannya. */
async function convert(id: string, file: FileInfo) {
  let url: string | null = null
  let error = ''
  try {
    url = await api.fileOffice(file.path)
  } catch (e) {
    error = String(e)
  }
  if (!getState().browserTabs.some((tab) => tab.id === id)) return
  if (!url) return patch(id, { web: false, file: { ...file, kind: 'office', url: error || 'none' } })
  patch(id, { web: true, file: { ...file, url }, page: NO_PAGE })
  await api.browserGo(id, url)
}
export async function reloadView(id: string) {
  const tab = getState().browserTabs.find((x) => x.id === id)
  const file = fileOf(tab)
  if (!tab || tab.image) return
  if (!file) return api.browserDo(id, tab.page.loading ? 'stop' : 'reload').catch(fail)
  try {
    const now = await api.fileInfo(file.path)
    if (now.kind === 'office') return await convert(id, now)
    if (!tab.web) return patch(id, { file: now })
    await api.browserDo(id, 'reload')
  } catch (e) {
    fail(e)
  }
}
/** Diperbarui sendiri selagi terlihat, misalnya saat Pi menulis ulang filenya. */
export async function refreshView(id: string) {
  const tab = getState().browserTabs.find((x) => x.id === id)
  if (!tab?.file?.path || tab.web || tab.file.kind === 'office') return
  const now = await api.fileInfo(tab.file.path).catch(() => null)
  if (now && (now.modified !== tab.file.modified || now.size !== tab.file.size)) patch(id, { file: now })
}
export async function chooseFile() {
  const path = await api.chooseFile(current()?.cwd ?? '').catch(fail)
  if (path) await openFile(path)
}

export function onViewKey(key: BrowserKey) {
  if (key === 'new') newView()
  else if (key === 'close') closeView(getState().browserTab)
  else if (key === 'address') focusAddress()
  else {
    stepView(key === 'next' ? 1 : -1)
    // Tetap di dalam halaman, supaya Ctrl+Tab bisa ditekan berturut-turut.
    if (activeView()?.page.url) setTimeout(() => void api.browserDo(getState().browserTab, 'focus'), 60)
    else focusAddress()
  }
}

export function listenBrowser() {
  void api.onBrowser(({ tab, ...page }: BrowserPage & { tab: string }) => patch(tab, { page }))
  void api.onBrowserTab((id, front, opener) => {
    set({ browserTabs: [...getState().browserTabs, { id, opener, web: true, page: NO_PAGE }] })
    if (front) switchView(id)
  })
  // Panelnya terbuka sendiri, supaya yang dikerjakan Pi selalu terlihat.
  void api.onBrowserFront((id) => {
    if (!getState().browserTabs.some((tab) => tab.id === id)) return
    switchView(id)
  })
  void api.onBrowserPi(({ tab, busy, held, reason }) => {
    set({ browserBusy: busy, browserBy: tab, ...(held && { browserHeld: true, browserReason: reason ?? '' }) })
    if (held) alertUser(1, reason || t('Pi menunggu kamu di browser.'))
  })
  // Pi sudah selesai atau dihentikan: browser tidak perlu dikembalikan lagi.
  subscribe(() => {
    const { browserBy, tabs } = getState()
    if (browserBy && !tabs.some((tab) => tab.id === browserBy && isBusy(tab))) {
      if (getState().browserHeld) void api.browserHold(false, true).catch(fail)
      set({ browserBy: '', browserBusy: false, browserHeld: false, browserReason: '' })
    }
  })
  void api.onBrowserClose(closeView)
  void api.onBrowserFile((path) => void openFile(path, ''))
  void api.onBrowserKey(onViewKey)
}
export async function holdBrowser(held: boolean) {
  try {
    await api.browserHold(held)
    set({ browserHeld: held, browserReason: '' })
    const tab = activeView()
    if (held && tab?.web) void api.browserDo(tab.id, 'focus')
  } catch (e) {
    fail(e)
  }
}
export const saveWidth = (browserWidth: number) => setPrefs({ browserWidth })
