// Editor teks di tab file. Dimuat saat pertama dibutuhkan, karena CodeMirror cukup besar.
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { getChunks, getOriginalDoc, goToNextChunk, goToPreviousChunk, presentableDiff, unifiedMergeView } from '@codemirror/merge'
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, StateField, type Extension, type StateEffect } from '@codemirror/state'
import { drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, showTooltip, tooltips, type Tooltip } from '@codemirror/view'
import { tagHighlighter, tags } from '@lezer/highlight'
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { api, errorText, type FileInfo } from './api'
import { forgetDraft, keepDraft, markUnsaved, readDraft } from './drafts'
import { t, tr } from './i18n'
import { searchPanel } from './search'
import { askAbout, fail, getState, set, toast, type BrowserTab } from './store'
import { Icon, Soft, Spacer, Tool } from './ui'

/** Pembanding yang sedang tampil: perubahan dari luar, versi di komputer, atau commit terakhir. */
type Review = '' | 'outside' | 'mine' | 'git'
interface Doc {
  path: string
  view: EditorView
  /** Isi file di komputer yang terakhir dilihat; menyimpan hanya boleh bila masih sama. */
  disk: string
  /** Ditulis pihak lain selagi ada editan yang belum disimpan. */
  clash: string | null
  review: Review
  /** Alasan tidak bisa diedit. */
  locked: string
  language: string
  scroll?: StateEffect<unknown>
  timer: number
  saving: boolean
  redraw: () => void
}
const docs = new Map<string, Doc>()
const [language, review, locked, phrases] = [new Compartment(), new Compartment(), new Compartment(), new Compartment()]

// Warnanya sama dengan blok kode di percakapan.
const colors = syntaxHighlighting(tagHighlighter([
  { tag: [tags.comment, tags.quote], class: 'hljs-comment' },
  { tag: [tags.keyword, tags.bool, tags.null, tags.tagName, tags.heading], class: 'hljs-keyword' },
  { tag: [tags.string, tags.special(tags.string), tags.inserted, tags.propertyName, tags.regexp], class: 'hljs-string' },
  { tag: [tags.number, tags.typeName, tags.className, tags.namespace, tags.atom], class: 'hljs-number' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.definition(tags.function(tags.variableName)), tags.attributeName, tags.meta, tags.link], class: 'hljs-title' },
  { tag: [tags.special(tags.variableName), tags.deleted, tags.invalid], class: 'hljs-variable' },
  { tag: tags.strong, class: 'edBold' },
  { tag: tags.emphasis, class: 'edItalic' }
]))

/** Baris yang diakhiri campuran `\r\n` dan `\n` dibagi di `\n` saja, supaya tersimpan persis seperti aslinya. */
function breakOf(text: string) {
  const all = text.split('\n').length - 1
  const windows = text.split('\r\n').length - 1
  return windows && windows === all && text.split('\r').length - 1 === all ? '\r\n' : '\n'
}
function unitOf(text: string) {
  const found = text.slice(0, 50_000).match(/^(\t+| {2,8})(?=\S)/gm) ?? []
  if (found.filter((x) => x[0] === '\t').length * 2 > found.length) return '\t'
  const least = Math.min(...found.filter((x) => x[0] === ' ').map((x) => x.length))
  return ' '.repeat(least === 2 || least === 3 || least === 4 || least === 8 ? least : 4)
}
const textOf = (doc: Doc) => doc.view.state.sliceDoc()
const isDirty = (doc: Doc) => textOf(doc) !== doc.disk
const words = () => EditorState.phrases.of({
  'Go to line': t('Ke baris'), go: 'OK', close: t('Tutup'), 'current match': t('hasil saat ini'), 'on line': t('di baris'),
  'replaced $ matches': t('$ hasil diganti'), 'replaced match on line $': t('Hasil di baris $ diganti')
})

function backUp(doc: Doc) {
  clearTimeout(doc.timer)
  doc.timer = 0
  if (docs.get(doc.path) !== doc) return
  const dirty = isDirty(doc)
  if (dirty) keepDraft(doc.path, { before: doc.disk, text: textOf(doc) })
  else forgetDraft(doc.path)
  markUnsaved(doc.path, dirty)
  doc.redraw()
}
function changed(doc: Doc) {
  // Tanda belum disimpan muncul seketika; perbandingan penuh menyusul.
  if (!getState().unsaved.includes(doc.path)) markUnsaved(doc.path, isDirty(doc))
  doc.timer ||= window.setTimeout(() => backUp(doc), 300)
}

function button(type: 'accept' | 'reject', action: (e: MouseEvent) => void) {
  const el = document.createElement('button')
  el.type = 'button'
  el.name = type
  el.textContent = t(type === 'accept' ? 'Terima' : 'Kembalikan')
  el.onmousedown = action
  return el
}
function compare(doc: Doc, kind: Review, original = '') {
  doc.review = kind
  const { state } = doc.view
  doc.view.dispatch({
    effects: review.reconfigure(kind ? unifiedMergeView({ original: state.toText(original), mergeControls: doc.locked ? false : button, diffConfig: { scanLimit: 500, timeout: 300 } }) : [])
  })
  if (kind && !chunksOf(doc)) compare(doc, '')
  doc.redraw()
}
const chunksOf = (doc: Doc) => getChunks(doc.view.state)?.chunks.length ?? 0

/** Pilihan kode → "Tanya Pi" dan "Perbaiki ini". */
async function toPi(view: EditorView, fix: boolean) {
  const doc = [...docs.values()].find((x) => x.view === view)
  if (!doc) return
  // Pi bekerja dengan file di komputer, jadi editannya harus sudah ada di sana.
  if (fix && !doc.locked && !(await saveFile(doc.path))) return
  const { doc: text, selection } = view.state
  const first = text.lineAt(selection.main.from)
  let last = text.lineAt(selection.main.to)
  // Pilihan yang berakhir di awal baris tidak mencakup baris itu.
  if (last.number > first.number && selection.main.to === last.from) last = text.line(last.number - 1)
  const lines = first === last || first.number === last.number ? `${first.number}` : `${first.number}-${last.number}`
  askAbout(
    { kind: 'code', name: `${doc.path.split('/').pop()}:${lines}`, path: doc.path, lines, text: text.sliceString(first.from, last.to) },
    fix ? t('Cari dan perbaiki masalah di kode ini langsung di filenya, lalu jelaskan singkat.') : ''
  )
  view.dispatch({ selection: { anchor: selection.main.head } })
}
const askTooltip = (state: EditorState): Tooltip | null => {
  const { main } = state.selection
  if (main.empty || !state.sliceDoc(main.from, Math.min(main.to, main.from + 500)).trim()) return null
  return {
    pos: main.from, above: true, arrow: false,
    create(view) {
      const dom = document.createElement('div')
      dom.className = 'askPi'
      for (const fix of view.state.readOnly ? [false] : [false, true]) {
        const el = document.createElement('button')
        el.type = 'button'
        el.name = fix ? 'fix' : 'ask'
        el.textContent = t(fix ? 'Perbaiki ini' : 'Tanya Pi')
        // Pilihannya jangan hilang karena tombolnya mengambil fokus.
        el.onmousedown = (e) => e.preventDefault()
        el.onclick = () => void toPi(view, fix).catch(fail)
        dom.append(el)
      }
      return { dom }
    }
  }
}
const askField = StateField.define<Tooltip | null>({
  create: askTooltip,
  // Hasil pencarian yang tersorot bukan pilihan pengguna.
  update: (value, tr) => (tr.isUserEvent('select.search') ? null : tr.docChanged || tr.selection || tr.reconfigured ? askTooltip(tr.state) : value),
  provide: (field) => showTooltip.from(field)
})

function createState(doc: Pick<Doc, 'path' | 'locked'>, text: string, disk: string): EditorState {
  const own = () => docs.get(doc.path)
  const extensions: Extension = [
    EditorState.lineSeparator.of(breakOf(disk || text)),
    indentUnit.of(unitOf(disk || text)), EditorState.tabSize.of(4),
    lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(), drawSelection(), dropCursor(),
    indentOnInput(), bracketMatching(), closeBrackets(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true, createPanel: searchPanel }), colors,
    askField, tooltips({ parent: document.body }), phrases.of(words()), language.of([]), review.of([]), locked.of([EditorState.readOnly.of(!!doc.locked), EditorView.editable.of(!doc.locked)]),
    EditorView.contentAttributes.of({ 'aria-label': t('Isi file'), spellcheck: 'false' }),
    keymap.of([
      { key: 'Mod-s', run: () => (void saveFile(doc.path), true), preventDefault: true },
      ...closeBracketsKeymap, ...searchKeymap, { key: 'Mod-Shift-z', run: redo, preventDefault: true }, ...historyKeymap, ...foldKeymap, ...defaultKeymap, indentWithTab
    ]),
    EditorView.updateListener.of((update) => {
      const it = own()
      if (!it) return
      if (update.docChanged) changed(it)
      // Semua bagian sudah diterima atau dikembalikan.
      if (it.review && !chunksOf(it) && getChunks(update.state)) queueMicrotask(() => it.review && !chunksOf(it) && compare(it, ''))
      if (update.docChanged || update.selectionSet || update.transactions.length) it.redraw()
    })
  ]
  return EditorState.create({ doc: text, extensions })
}

async function open(file: FileInfo): Promise<Doc> {
  const found = docs.get(file.path)
  if (found) return found
  const draft = readDraft(file.path)
  const { text: disk, cut, broken } = await api.fileText(file.path).catch((e) => {
    // Filenya sudah dihapus, tetapi editannya masih ada.
    if (draft) return { text: '', cut: false, broken: false }
    throw e
  })
  const again = docs.get(file.path)
  if (again) return again
  const reason = cut ? tr('File ini terlalu besar untuk diedit di sini, jadi hanya bagian awalnya yang ditampilkan.')
    : broken ? tr('File ini bukan teks UTF-8, jadi hanya bisa dilihat supaya isinya tidak rusak.') : ''
  const kept = !reason && draft && draft.text !== disk ? draft : null
  const doc: Doc = {
    path: file.path, disk, clash: null, review: '', locked: reason, language: '', timer: 0, saving: false, redraw: () => {},
    view: new EditorView({ state: createState({ path: file.path, locked: reason }, kept ? kept.text : disk, disk) })
  }
  docs.set(file.path, doc)
  if (kept && kept.before !== disk) {
    doc.disk = kept.before
    doc.clash = disk
  }
  markUnsaved(doc.path, !!kept)
  if (!kept) forgetDraft(doc.path)
  void loadLanguage(doc, file.name)
  return doc
}
async function loadLanguage(doc: Doc, name: string) {
  const first = doc.view.state.doc.line(1).text
  const found = LanguageDescription.matchFilename(languages, name)
    ?? (/^#!.*\b(ba|z|da)?sh\b/.test(first) || /^\.?(env|bash|zsh|profile)/.test(name) ? LanguageDescription.matchLanguageName(languages, 'shell') : /^#!.*python/.test(first) ? LanguageDescription.matchLanguageName(languages, 'python') : null)
  if (!found) return
  const support = await found.load().catch(() => null)
  if (!support || docs.get(doc.path) !== doc) return
  doc.language = found.name
  doc.view.dispatch({ effects: language.reconfigure(support) })
  doc.redraw()
}

/** Ganti isinya sesedikit mungkin, supaya kursor dan gulirannya tetap. */
function replace(doc: Doc, text: string) {
  const { state } = doc.view
  if (breakOf(text) !== state.lineBreak && text.includes('\n')) {
    doc.review = ''
    doc.view.setState(createState(doc, text, text))
    return void loadLanguage(doc, doc.path.split('/').pop()!)
  }
  const [from, to] = [state.doc.toString(), state.toText(text).toString()]
  doc.view.dispatch({
    changes: presentableDiff(from, to, { scanLimit: 500, timeout: 300 }).map((x) => ({ from: x.fromA, to: x.toA, insert: state.toText(to.slice(x.fromB, x.toB).replace(/\n/g, state.lineBreak)) }))
  })
}
/** Sesuaikan dengan file di komputer. */
async function sync(doc: Doc) {
  if (doc.saving) return
  const { text, cut, broken } = await api.fileText(doc.path)
  if (docs.get(doc.path) !== doc || doc.saving || text === (doc.clash ?? doc.disk)) return
  if (doc.locked || cut || broken) return void (await reopen(doc))
  if (textOf(doc) === text) {
    doc.disk = text
    doc.clash = null
  } else if (isDirty(doc)) doc.clash = text
  else {
    const before = doc.disk
    doc.disk = text
    replace(doc, text)
    // Perubahan beruntun dikumpulkan terhadap versi yang terakhir dilihat pengguna.
    if (!doc.review) compare(doc, 'outside', before)
  }
  backUp(doc)
}
async function reopen(doc: Doc) {
  const parent = doc.view.dom.parentElement
  const { redraw } = doc
  dropFile(doc.path)
  const file = await api.fileInfo(doc.path)
  const next = await open(file)
  next.redraw = redraw
  parent?.append(next.view.dom)
  redraw()
}

export async function saveFile(path: string): Promise<boolean> {
  const doc = docs.get(path)
  if (!doc || doc.locked || doc.saving) return false
  if (doc.clash !== null) {
    toast(tr('File ini juga berubah di komputer. Pilih dulu versi mana yang dipakai.'))
    return false
  }
  if (!isDirty(doc)) return true
  doc.saving = true
  const text = textOf(doc)
  try {
    const file = await api.fileSave(path, doc.disk, text)
    if (!file) {
      doc.saving = false
      await sync(doc)
      if (doc.clash !== null) toast(tr('File ini juga berubah di komputer. Pilih dulu versi mana yang dipakai.'))
      return false
    }
    doc.disk = text
    if (doc.review === 'mine') compare(doc, '')
    backUp(doc)
    set({ browserTabs: getState().browserTabs.map((tab) => (tab.file?.path === path && tab.file.kind !== 'office' ? { ...tab, file: { ...tab.file, size: file.size, modified: file.modified } } : tab)) })
    // Tab situs yang menampilkan file yang sama ikut diperbarui.
    for (const tab of getState().browserTabs) if (tab.web && tab.page.url.split('#')[0] === file.url) void api.browserDo(tab.id, 'reload').catch(() => {})
    return true
  } catch (e) {
    fail(e)
    return false
  } finally {
    doc.saving = false
    doc.redraw()
  }
}
/** Lepaskan editornya; editan yang belum disimpan ikut dibuang. */
export function dropFile(path: string) {
  const doc = docs.get(path)
  docs.delete(path)
  clearTimeout(doc?.timer)
  doc?.view.destroy()
  forgetDraft(path)
  markUnsaved(path, false)
}

async function toggleGit(doc: Doc) {
  if (doc.review === 'git') return compare(doc, '')
  const committed = await api.fileCommitted(doc.path)
  if (committed === null) return toast(tr('File ini belum ada di Git.'))
  compare(doc, 'git', committed)
  if (!doc.review) return toast(tr('Sama dengan commit terakhir.'))
  goToNextChunk(doc.view)
}

const NOTES: Record<Exclude<Review, ''>, string> = {
  outside: tr('File ini baru diubah.'),
  mine: tr('Editanmu dibandingkan dengan yang di komputer.'),
  git: tr('Dibandingkan dengan commit terakhir.')
}
function Bars({ doc }: { doc: Doc }) {
  const run = (work: (view: EditorView) => unknown) => () => (work(doc.view), doc.view.focus())
  if (doc.clash !== null)
    return (
      <div className="editBar warn" role="alert">
        <span>{t('File ini juga berubah di komputer sejak kamu mengeditnya.')}</span>
        <Spacer />
        <Soft action="useDisk" onClick={() => {
          const text = doc.clash!
          doc.disk = text
          doc.clash = null
          compare(doc, '')
          replace(doc, text)
          backUp(doc)
        }}>{t('Pakai yang di komputer')}</Soft>
        <Soft action="useMine" onClick={() => {
          const text = doc.clash!
          doc.disk = text
          doc.clash = null
          compare(doc, 'mine', text)
          backUp(doc)
        }}>{t('Pertahankan editanku')}</Soft>
      </div>
    )
  if (!doc.review) return null
  return (
    <div className="editBar">
      <span>{t(NOTES[doc.review])} <b>{`${chunksOf(doc)} ${t('bagian')}`}</b></span>
      <Spacer />
      <Tool action="prevChange" icon="up" size={15} label={t('Perubahan sebelumnya')} onClick={run(goToPreviousChunk)} />
      <Tool action="nextChange" icon="down" size={15} label={t('Perubahan berikutnya')} onClick={run(goToNextChunk)} />
      {doc.review === 'outside' && (
        <Soft action="revertAll" onClick={() => {
          const before = getOriginalDoc(doc.view.state).toString()
          compare(doc, '')
          replace(doc, before.replace(/\n/g, doc.view.state.lineBreak))
        }}>{t('Kembalikan semua')}</Soft>
      )}
      <Soft action="endReview" onClick={() => compare(doc, '')}>{t(doc.review === 'outside' ? 'Terima semua' : 'Selesai')}</Soft>
    </div>
  )
}

export default function Editor({ tab }: { tab: BrowserTab }) {
  const file = tab.file!
  const [doc, setDoc] = useState<Doc | null>(null)
  const [error, setError] = useState('')
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    open(file).then((doc) => live && setDoc(doc), (e) => live && setError(errorText(e)))
    return () => void (live = false)
  }, [file.path])
  useLayoutEffect(() => {
    if (!doc) return
    let frame = 0
    // Sekali per bingkai, walau CodeMirror mengabarkan banyak perubahan.
    doc.redraw = () => (frame ||= requestAnimationFrame(() => ((frame = 0), redraw())))
    box.current!.append(doc.view.dom)
    doc.view.dispatch({ effects: [phrases.reconfigure(words()), ...(doc.scroll ? [doc.scroll] : [])] })
    // Dari daftar file atau percakapan boleh langsung mengetik, kecuali sedang mengetik di tempat lain.
    if (!document.activeElement || document.activeElement === document.body || document.activeElement.closest('#browser')) doc.view.focus()
    return () => {
      cancelAnimationFrame(frame)
      doc.redraw = () => {}
      if (docs.get(doc.path) !== doc) return
      doc.scroll = doc.view.scrollSnapshot()
      if (doc.timer) backUp(doc)
      doc.view.dom.remove()
    }
  }, [doc])
  useEffect(() => {
    const now = docs.get(file.path)
    if (now) void sync(now).catch(() => {})
  }, [file.modified, file.size, doc])
  useEffect(() => {
    if (!doc || !tab.goto) return
    const { state } = doc.view
    const line = state.doc.line(Math.min(tab.goto.line, state.doc.lines))
    doc.view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) })
    doc.view.focus()
  }, [doc, tab.goto])

  if (error) return <div className="previewNote"><Icon name="file" size={34} /><p>{t(error)}</p></div>
  // Bisa berganti di dalam `reopen`.
  const now = docs.get(file.path) ?? doc
  const { state } = now?.view ?? {}
  const at = state?.doc.lineAt(state.selection.main.head)
  return (
    <div className="codeEdit">
      {now?.locked && <div className="editBar"><span>{t(now.locked)}</span></div>}
      {now && <Bars doc={now} />}
      <div className="editBox" ref={box} />
      {now && at && (
        <div className="editFoot">
          <span>{`${t('Baris')} ${at.number}, ${t('Kolom')} ${state!.selection.main.head - at.from + 1}`}</span>
          {now.language && <span>{now.language}</span>}
          <Spacer />
          {!now.locked && (
            <>
              <Tool action="editUndo" icon="undo" size={15} label={`${t('Urungkan')} (Ctrl+Z)`} onClick={() => undo(now.view)} />
              <Tool action="editRedo" icon="redo" size={15} label={`${t('Ulangi')} (Ctrl+Shift+Z)`} onClick={() => redo(now.view)} />
            </>
          )}
          <Tool action="editFind" icon="search" size={15} label={`${t('Cari dan ganti')} (Ctrl+F)`} onClick={() => openSearchPanel(now.view)} />
          <Tool action="editChanges" icon="branch" size={15} cls={now.review === 'git' ? 'on' : ''} label={t('Perubahan sejak commit terakhir')} onClick={() => void toggleGit(now).catch(fail)} />
          {!now.locked && (
            <button type="button" data-do="editSave" className="saveFile" title="Ctrl+S" disabled={!getState().unsaved.includes(file.path)} onClick={() => void saveFile(file.path)}>
              {t('Simpan')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Yang diketik tepat sebelum aplikasi ditutup ikut dicadangkan.
addEventListener('pagehide', () => docs.forEach((doc) => doc.timer && backUp(doc)))
