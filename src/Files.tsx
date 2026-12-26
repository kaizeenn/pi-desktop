// Daftar file proyek di sisi panel, pencari file (Ctrl+P), dan pertanyaan sebelum menutup editan.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { api, errorText, folderName, type Entry } from './api'
import { t } from './i18n'
import { closeModal, current, openModal, useApp } from './store'
import { Button, Cut, FileIcon, Icon, Spacer, Tool } from './ui'
import { activeView, closeView, openFile } from './viewer'

const open = new Set<string>()
const known = new Map<string, Entry[] | string>()

function Branch({ path, depth, shown }: { path: string; depth: number; shown: () => void }) {
  const { unsaved } = useApp()
  const list = known.get(path)
  const active = activeView()?.file?.path
  if (!list) return null
  if (typeof list === 'string') return <p className="treeNote">{t(list)}</p>
  return list.map((entry) => {
    const on = open.has(entry.path)
    return (
      <div key={entry.path} role="none">
        <button
          type="button" role="treeitem" data-do={entry.folder ? 'treeFolder' : 'treeFile'} title={entry.name} aria-expanded={entry.folder ? on : undefined} aria-selected={entry.path === active}
          className={entry.path === active ? 'on' : ''} style={{ '--depth': depth } as React.CSSProperties}
          onClick={() => {
            if (!entry.folder) return void openFile(entry.path)
            if (on) open.delete(entry.path)
            else open.add(entry.path)
            shown()
          }}
        >
          {entry.folder ? <Icon name={on ? 'down' : 'right'} size={13} /> : <i className="treeGap" />}
          {entry.folder ? <Icon name="folder" size={15} cls="file-folder" /> : <FileIcon name={entry.name} />}
          <Cut>{entry.name}</Cut>
          {unsaved.includes(entry.path) && <i className="unsaved" title={t('Belum disimpan')} />}
        </button>
        {entry.folder && on && <Branch path={entry.path} depth={depth + 1} shown={shown} />}
      </div>
    )
  })
}
export function Tree() {
  const { tabs, active } = useApp()
  const root = tabs.find((tab) => tab.id === active)?.cwd ?? ''
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const load = async () => {
    const paths = [root, ...[...open].filter((path) => path.startsWith(root === '/' ? '/' : `${root}/`))].filter(Boolean)
    const before = paths.map((path) => JSON.stringify(known.get(path))).join()
    await Promise.all(paths.map(async (path) => known.set(path, await api.folderList(path).catch(errorText))))
    if (before !== paths.map((path) => JSON.stringify(known.get(path))).join()) redraw()
  }
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 2500)
    return () => clearInterval(timer)
  }, [root])
  return (
    <nav id="tree" aria-label={t('File proyek')}>
      <div className="treeHead">
        <b title={root}>{folderName(root)}</b>
        <Spacer />
        <Tool action="findFile" icon="search" size={14} label={`${t('Cari file')} (Ctrl+P)`} onClick={findFile} />
      </div>
      <div className="treeList" role="tree">
        <Branch path={root} depth={0} shown={() => (redraw(), void load())} />
      </div>
    </nav>
  )
}

/** Semua huruf harus ada berurutan; nama file dan awal kata lebih diutamakan. */
export function score(path: string, query: string): number {
  const [text, name] = [path.toLowerCase(), path.toLowerCase().split('/').pop()!]
  if (name.startsWith(query)) return 4000 - path.length
  if (name.includes(query)) return 3000 - path.length
  if (text.includes(query)) return 2000 - path.length
  let at = -1
  let gaps = 0
  for (const letter of query) {
    const next = text.indexOf(letter, at + 1)
    if (next < 0) return -Infinity
    if (at >= 0) gaps += next - at - 1
    at = next
  }
  return 1000 - gaps * 3 - path.length
}
function Finder({ cwd }: { cwd: string }) {
  const [files, setFiles] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => void api.projectFiles(cwd).then(setFiles, (e) => setError(errorText(e))), [cwd])
  const found = useMemo(() => {
    const typed = query.replace(/:\d*$/, '').replace(/\s+/g, '').toLowerCase()
    if (!files || !typed) return files?.slice(0, 60) ?? []
    return files.map((path) => ({ path, rank: score(path, typed) })).filter((x) => x.rank > -Infinity).sort((a, b) => b.rank - a.rank).slice(0, 60).map((x) => x.path)
  }, [files, query])
  useEffect(() => void list.current?.children[at]?.scrollIntoView({ block: 'nearest' }), [at, found])
  const pick = (path?: string) => {
    if (!path) return
    closeModal()
    void openFile(`${cwd}/${path}${/:\d+$/.exec(query)?.[0] ?? ''}`, '')
  }
  return (
    <div className="finder">
      <div className="find">
        <Icon name="search" size={16} />
        <input
          id="findFile" placeholder={t('Nama file, misalnya app.ts:20')} aria-label={t('Cari file')} spellCheck={false} autoComplete="off" value={query}
          onChange={(e) => (setQuery(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
            if (step && found.length) setAt((at + step + found.length) % found.length)
            else if (e.key === 'Enter') pick(found[at])
            else return
            e.preventDefault()
          }}
        />
      </div>
      <div className="finderList" ref={list}>
        {found.map((path, i) => (
          <button type="button" key={path} data-do="foundFile" className={i === at ? 'on' : ''} title={path} onClick={() => pick(path)}>
            <FileIcon name={path.split('/').pop()!} />
            <b>{path.split('/').pop()}</b>
            <Cut>{path.split('/').slice(0, -1).join('/')}</Cut>
          </button>
        ))}
      </div>
      {!!found.length && <div className="finderKeys"><kbd>↑</kbd><kbd>↓</kbd> {t('memilih')} <kbd>Enter</kbd> {t('membuka')} <kbd>Esc</kbd> {t('menutup')}</div>}
      {!found.length && <p className="treeNote">{error || t(files ? 'Tidak ada file yang cocok.' : 'Memuat…')}</p>}
    </div>
  )
}
export function findFile() {
  const cwd = current()?.cwd
  if (cwd) openModal(t('Cari file'), <Finder cwd={cwd} />)
}

export function askSave(id: string, path: string) {
  const end = async (save: boolean) => {
    if (save && !(await (await import('./Editor')).saveFile(path))) return closeModal()
    closeModal()
    closeView(id, true)
  }
  openModal(
    t('Simpan perubahan?'),
    <>
      <p>{`${folderName(path)} ${t('punya perubahan yang belum disimpan.')}`}</p>
      <div className="row buttons">
        <Button action="dismiss" cls="soft" onClick={closeModal}>{t('Batal')}</Button>
        <Button action="dropEdits" cls="danger" onClick={() => void end(false)}>{t('Jangan simpan')}</Button>
        <Button action="saveEdits" cls="primary" onClick={() => void end(true)}>{t('Simpan')}</Button>
      </div>
    </>
  )
}
