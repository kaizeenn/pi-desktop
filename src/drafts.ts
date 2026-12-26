// Editan yang belum disimpan. Dicadangkan di localStorage supaya selamat dari aplikasi yang tertutup atau crash.
import { getState, set, toast } from './store'
import { tr } from './i18n'

export interface Draft {
  /** Isi file di komputer saat mulai diedit. */
  before: string
  text: string
}
const KEY = 'draf:'
let warned = false

export function readDraft(path: string): Draft | null {
  try {
    const found = JSON.parse(localStorage.getItem(KEY + path) ?? 'null')
    return typeof found?.text === 'string' && typeof found.before === 'string' ? found : null
  } catch {
    return null
  }
}
export function keepDraft(path: string, draft: Draft) {
  try {
    localStorage.setItem(KEY + path, JSON.stringify(draft))
  } catch {
    if (!warned) toast(tr('Editanmu terlalu besar untuk dicadangkan. Simpan sebelum menutup aplikasi.'), 8000)
    warned = true
  }
}
export const forgetDraft = (path: string) => localStorage.removeItem(KEY + path)
export const draftPaths = () => Object.keys(localStorage).filter((key) => key.startsWith(KEY)).map((key) => key.slice(KEY.length))

export function markUnsaved(path: string, yes: boolean) {
  const { unsaved } = getState()
  if (unsaved.includes(path) !== yes) set({ unsaved: yes ? [...unsaved, path] : unsaved.filter((x) => x !== path) })
}
