import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { api, errorText, type Attachment, type Json, type Session } from './api'
import { Browser } from './Browser'
import { findFile } from './Files'
import { listenBrowser, openFile, restoreDrafts, saveShown, toggleBrowser } from './viewer'
import { inTerminal, isTerminalKey, newTerminal, TerminalPanel, toggleTerminal } from './Terminal'
import { DragLayer, startDrag } from './drag'
import { t, tr } from './i18n'
import { combo, LEVELS, MODES, openModels, openModes } from './Menus'
import { Overlays } from './Overlays'
import { Panel } from './Panel'
import { Prefs } from './Prefs'
import {
  addAttachments, addProject, boot, closeFloat, closeModal, closePane, closeTab, focusComposer, focusPane, openBeside, placeSession, placeTab, splitWith, compact, current, fail, fillDraft, getState, hasMessages, isBusy,
  isLight, isStill, modelName, newTab, openFloat, openModal, openPage, openSession, pickLevel, projectName,
  removeAttachment, removeSessions, renameSession, respond, send, set, setDraft, setPrefs, shortPath, stop, switchTo, titleOf, toast,
  useApp, openFolder, type Tab
} from './store'
import { Stopped, Thread } from './Thread'
import { Button, Cap, Cut, Down, Field, Find, Form, Guard, Icon, Mascot, ModelIcon, Option, Sep, Soft, Spacer, Tool } from './ui'

const INSTALL = 'npm install -g @earendil-works/pi-coding-agent'
const QUICK = [
  ['code', tr('Tinjau kode'), tr('Tinjau kode di proyek ini dan prioritaskan masalah yang bisa menyebabkan bug.')],
  ['bug', tr('Cari bug'), tr('Bantu telusuri penyebab bug dan buat langkah untuk mereproduksinya.')],
  ['file', tr('Buat dokumentasi'), tr('Buat dokumentasi README untuk proyek ini, mulai dari cara menjalankannya.')],
  ['idea', tr('Cari ide'), tr('Beri tiga ide fitur baru untuk proyek ini beserta manfaatnya.')]
]

// ---------- dialog ----------
const askClose = (tab: Tab) =>
  isBusy(tab)
    ? openModal(
        t('Tutup tab yang masih bekerja?'),
        <Form action="reallyClose" submit={t('Hentikan dan tutup')} danger onCancel={closeModal} onSubmit={() => (closeModal(), closeTab(tab.id))}>
          <p>{t('Pi masih mengerjakan sesuatu di tab ini. Percakapannya tetap tersimpan.')}</p>
        </Form>
      )
    : closeTab(tab.id)

function AddProject() {
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  return (
    <Form
      action="createProj" submit={t('Tambah proyek')} onCancel={closeModal}
      onSubmit={async () => {
        if (!path.trim()) throw new Error(tr('Pilih folder proyek.'))
        const project = await addProject(name.trim() || null, path)
        closeModal()
        openFolder(project.path)
      }}
    >
      <Field label={t('Lokasi folder')}>
        <div className="row">
          <input id="ppath" type="text" value={path} placeholder="~/Proyek/nama-proyek" spellCheck={false} onChange={(e) => setPath(e.target.value)} />
          <Soft action="browse" icon="folder" onClick={() => api.chooseFolder().then((picked) => picked && setPath(picked), fail)}>
            {t('Pilih folder')}
          </Soft>
        </div>
      </Field>
      <Field label={t('Nama proyek')} id="pname" value={name} maxLength={44} placeholder={path.split('/').filter(Boolean).pop() ?? t('Nama proyek')} onChange={(e) => setName(e.target.value)} />
      <p>{t('Pi bisa membaca dan mengubah file di dalam folder ini sesuai mode izin.')}</p>
    </Form>
  )
}
export const openAddProject = () => openModal(t('Tambah proyek'), <AddProject />)

function History({ project, initial = '' }: { project?: string; initial?: string }) {
  const { sessions } = useApp()
  const [query, setQuery] = useState(initial)
  const [found, setFound] = useState<Set<string>>(new Set())
  const text = query.trim().toLowerCase()
  useEffect(() => {
    if (text.length < 2) return setFound(new Set())
    let live = true
    const timer = setTimeout(() => api.searchSessions(text).then((paths) => live && setFound(new Set(paths)), fail), 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [text])
  const shown = sessions.filter(
    (s) => (!project || s.cwd === project) && (!text || s.title.toLowerCase().includes(text) || found.has(s.path))
  )
  return (
    <>
      {project && (
        <>
          <div className="sub path">{shortPath(project)}</div>
          <div className="row projectActions">
            <Button action="newAt" cls="primary" onClick={() => (closeModal(), newTab(project))}>
              <Icon name="plus" size={17} />
              {t('Percakapan baru')}
            </Button>
            <Soft
              action="removeProj"
              onClick={() => api.removeProject(project).then((projects) => (set({ projects }), closeModal(), toast(tr('Proyek dihapus dari daftar. Isi foldernya tetap ada.'))), fail)}
            >
              {t('Hapus dari daftar')}
            </Soft>
          </div>
        </>
      )}
      <Find id="search" label={t('Cari judul atau isi pesan')} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div id="results">
        {shown.slice(0, 200).map((s) => (
          <div key={s.path} className="hrow">
            <Option action="open" icon="chat" text={s.title} extra={<small>{projectName(s.cwd)}</small>} onClick={() => (closeModal(), openSession(s))} />
            <Tool action="delete" icon="trash" size={16} cls="erase" label={`${t('Hapus')} ${s.title}`} onClick={() => askDelete(s, () => openHistory(project, query))} />
          </div>
        ))}
        {!shown.length && <p className="sub">{t('Tidak ada percakapan yang cocok.')}</p>}
      </div>
    </>
  )
}
const openHistory = (project?: string, query?: string) =>
  openModal(project ? projectName(project) : t('Cari percakapan'), <History project={project} initial={query} />)
const askDelete = (session: Session, done?: () => void) =>
  openModal(
    t('Hapus percakapan?'),
    <Form action="reallyDelete" submit={t('Hapus')} danger onCancel={closeModal} onSubmit={() => removeSessions([session.path]).then(closeModal)}>
      <p>“{session.title}” {t('akan dipindahkan ke tempat sampah.')}</p>
    </Form>,
    done
  )

function Rename({ session }: { session: Session }) {
  const [name, setName] = useState(session.title)
  return (
    <Form
      action="retitle" submit={t('Simpan')} onCancel={closeModal}
      onSubmit={async () => {
        if (!name.trim()) throw new Error(tr('Judul perlu diisi.'))
        await renameSession(session, name.trim())
        closeModal()
      }}
    >
      <Field label={t('Judul percakapan')} id="rename" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
    </Form>
  )
}
const SessionMenu = ({ session }: { session: Session }) => (
  <>
    <Option action="beside" icon="columns" text={t('Buka di samping')} onClick={() => (closeFloat(), openBeside(session))} />
    <Option action="rename" icon="edit" text={t('Ubah judul')} onClick={() => openModal(t('Ubah judul'), <Rename session={session} />)} />
    <Option action="delete" icon="trash" cls="red" text={t('Hapus percakapan')} onClick={() => askDelete(session)} />
  </>
)

// ---------- kerangka ----------
const toggleSide = () => (innerWidth <= 800 ? set({ drawer: !getState().drawer }) : setPrefs({ narrow: !getState().prefs.narrow }))

/** `memo` karena daftarnya bisa ratusan, sedangkan panel digambar ulang setiap kali jawaban bertambah. */
const SessionRow = memo(({ session, here, mark }: { session: Session; here: boolean; mark: ReactNode }) => (
  <div className={`hrow ${here ? 'here' : ''}`}>
    <Button action="open" title={session.title} cls="link chatlink" onClick={() => openSession(session)} onPointerDown={(e) => startDrag(e, session.title, (side) => placeSession(session, side))}>
      {mark || <Icon name="chat" size={16} />}
      <Cut>{session.title}</Cut>
    </Button>
    <Tool action="delete" icon="trash" size={15} cls="erase" label={`${t('Hapus')} ${session.title}`} onClick={() => askDelete(session)} />
    <Tool action="more" icon="dots" size={16} cls="more" label={t('Pilihan percakapan')} onClick={(e) => openFloat(e.currentTarget, () => <SessionMenu session={session} />)} />
  </div>
))
const FEW = 7

function Sidebar() {
  const [all, setAll] = useState(false)
  const { prefs, projects, sessions, tabs, active } = useApp()
  const here = tabs.find((tab) => tab.id === active)?.session
  return (
    <aside id="sidebar" aria-label={t('Navigasi')}>
      <div className="brand">
        <img src="./pi.svg" alt="" />
        Pi <span>Desktop</span>
        <Spacer />
        <Tool action="side" icon="panel" label={t('Tutup panel samping')} onClick={toggleSide} />
      </div>
      <div className="navActions">
        <Button action="new" cls="link new" onClick={() => newTab()}>
          <Icon name="edit" />
          {t('Percakapan baru')}
          <Spacer />
          <kbd>{prefs.keys[0]}</kbd>
        </Button>
        <Button action="search" cls="link" onClick={() => openHistory()}>
          <Icon name="search" />
          {t('Cari percakapan')}
          <Spacer />
          <kbd>{prefs.keys[1]}</kbd>
        </Button>
      </div>
      <div className={`scrollnav ${all ? 'showAll' : ''}`}>
        <div className="label">
          {t('Proyek')}
          <Spacer />
          <Tool action="addProj" icon="plus" size={16} label={t('Tambah proyek')} onClick={openAddProject} />
        </div>
        {projects.map((p, i) => (
          <Button key={p.path} action={`project:${i}`} title={p.path} cls="link project" onClick={() => openHistory(p.path)}>
            <span className={`folder f${i % 4}`}>
              <Icon name="folder" />
            </span>
            <Cut>{p.name}</Cut>
            <Spacer />
            <Icon name="right" size={14} cls="onHover" />
          </Button>
        ))}
        {!projects.length && <small className="blank">{t('Belum ada proyek')}</small>}
        <div className="label recent">
          {t('Terbaru')}
          <Spacer />
          {sessions.length > FEW && (
            <Tool action="toggleAll" icon="clock" size={16} cls={all ? 'on' : ''} label={t(all ? 'Tampilkan lebih sedikit' : 'Lihat semua')} onClick={() => setAll(!all)} />
          )}
        </div>
        {(all ? sessions : sessions.slice(0, FEW)).map((s) => {
          const open = tabs.find((tab) => tab.session === s.path)
          return <SessionRow key={s.path} session={s} here={s.path === here} mark={open ? activity(open) : null} />
        })}
        {!sessions.length && <small className="blank">{t('Belum ada percakapan')}</small>}
        {sessions.length > FEW && (
          <Button action="history" cls="link all" aria-expanded={all} onClick={() => setAll(!all)}>
            <Icon name={all ? 'x' : 'dots'} size={16} />
            {all ? t('Tampilkan lebih sedikit') : `${t('Lihat semua')} (${sessions.length})`}
          </Button>
        )}
      </div>
      <div className="foot">
        <Button action="settings" cls="link" onClick={() => openPage(0)}>
          <Icon name="gear" size={19} />
          {t('Pengaturan')}
          <Spacer />
          <kbd>{prefs.keys[2]}</kbd>
        </Button>
      </div>
    </aside>
  )
}

/** Penanda kecil: butuh jawaban, sedang bekerja, atau selesai di tab lain. */
function activity(tab: Tab) {
  if (tab.chat.approvals.length || tab.chat.dialogs.length) return <span className="dot ask" role="img" aria-label={t('Butuh jawabanmu')} />
  if (isBusy(tab)) return <span className="spinner" role="img" aria-label={t('Sedang bekerja')} />
  if (tab.unseen) return <span className="dot" role="img" aria-label={t('Selesai')} />
  return null
}

function NewsList() {
  const { news } = useApp()
  return (
    <div className="news">
      <Cap>{t('Pesan dari extension')}</Cap>
      {news.map((n) => (
        <div key={n.time + n.text} className={n.level}>
          <span>{n.text}</span>
          <small>{new Date(n.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
        </div>
      ))}
      <hr />
      <Option action="clearNews" icon="trash" text={t('Bersihkan')} onClick={() => (closeFloat(), set({ news: [], unread: '' }))} />
    </div>
  )
}

/** File dan folder boleh dilepas di mana saja di jendela, selama tidak ada dialog yang terbuka. */
function useDrop() {
  const [over, setOver] = useState<'' | 'attach' | 'view'>('')
  useEffect(() => {
    const free = () => getState().page === null && !getState().modal
    const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
      // Dilepas di atas panel browser berarti ingin dilihat, bukan dilampirkan.
      const panel = document.querySelector('#browser')?.getBoundingClientRect()
      const aside = payload.type !== 'leave' && !!panel && payload.position.x / devicePixelRatio >= panel.left
      if (payload.type === 'over') return setOver((now) => now && (aside ? 'view' : 'attach'))
      setOver(payload.type === 'enter' && payload.paths.length > 0 && free() ? (aside ? 'view' : 'attach') : '')
      if (payload.type !== 'drop' || !payload.paths.length || !free()) return
      if (aside) return payload.paths.forEach((path) => void openFile(path, ''))
      const { active } = getState()
      void api.attachPaths(payload.paths).then((files) => {
        addAttachments(files, active)
        focusComposer()
      }, fail)
    })
    return () => void listening.then((stop) => stop())
  }, [])
  return over
}

function Tabs() {
  const { tabs, active, panes, panel, terminalOpen, browserOpen, browserHeld, news, unread } = useApp()
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const reveal = () => void strip.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    addEventListener('resize', reveal)
    return () => removeEventListener('resize', reveal)
  }, [active, tabs.length])
  return (
    <header id="top">
      <Tool action="side" icon="panel" cls="reopen" label={t('Buka panel samping')} onClick={toggleSide} />
      <Tool
        action="tabList" icon="layers" cls="tabList" label={t('Tab terbuka')}
        onClick={(e) =>
          openFloat(e.currentTarget, () => (
            <>
              <Cap>{t('Tab terbuka')}</Cap>
              {getState().tabs.map((tab) => (
                <Option key={tab.id} action="tab" icon="chat" text={titleOf(tab)} tick={tab.id === active} onClick={() => switchTo(tab.id)} />
              ))}
            </>
          ))
        }
      />
      <div id="tabs" ref={strip} onWheel={(e) => void (e.currentTarget.scrollLeft += e.deltaY)}>
        {tabs.map((tab) => {
          const name = titleOf(tab)
          return (
            <div key={tab.id} className={`tab ${tab.id === active ? 'active' : panes.includes(tab.id) ? 'shown' : ''}`} onAuxClick={(e) => e.button === 1 && askClose(tab)}>
              <Button action="tab" cls="tabName" title={`${name}\n${shortPath(tab.cwd)}`} aria-current={tab.id === active || undefined} onClick={() => switchTo(tab.id)} onPointerDown={(e) => startDrag(e, name, (side) => placeTab(tab.id, side))}>
                {activity(tab) ?? <Icon name={hasMessages(tab) || tab.session ? 'chat' : 'edit'} size={16} />}
                <Cut>{name}</Cut>
              </Button>
              <Tool action="close" icon="x" size={15} cls="closeTab" label={`${t('Tutup tab')} ${name}`} onClick={() => askClose(tab)} />
            </div>
          )
        })}
      </div>
      <Tool action="new" icon="plus" label={t('Tab baru')} onClick={() => newTab()} />
      <Spacer />
      <div className="ttools">
        {news.length > 0 && (
          <Tool
            action="news" icon="bell" cls={`newsButton ${unread}`} label={t(unread ? 'Pesan dari extension, ada yang baru' : 'Pesan dari extension')}
            onClick={(e) => (set({ unread: '' }), openFloat(e.currentTarget, () => <NewsList />))}
          />
        )}
        <Tool action="theme" icon={isLight() ? 'moon' : 'sun'} label={t(isLight() ? 'Tema gelap' : 'Tema terang')} onClick={() => setPrefs({ theme: isLight() ? 'dark' : 'light' })} />
        <Sep />
        <Tool action="browser" icon="globe" label={t('Browser')} cls={`${browserOpen ? 'on' : ''} ${browserHeld ? 'waiting' : ''}`} onClick={toggleBrowser} />
        <Tool action="terminal" icon="terminal" label={t('Terminal')} cls={terminalOpen ? 'on' : ''} onClick={toggleTerminal} />
        <Tool action="info" icon="split" label={t('Detail proyek')} cls={panel === 'info' ? 'on' : ''} onClick={() => set({ panel: panel ? '' : 'info' })} />
      </div>
    </header>
  )
}

const STARS = Array.from({ length: 47 }, (_, i) => ({
  left: `${(i * 127.2) % 98}%`, top: `${(i * i * 19 + 7) % 43}%`, animationDelay: `${-((i % 17) * 0.47)}s`
}))
const PETALS = Array.from({ length: 9 }, (_, i) => ({
  left: `${72 + ((i * 37) % 27)}%`, top: `${50 + ((i * 13) % 16)}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${12 + (i % 4) * 2}s`
}))
/** Malam: bintang dan meteor. Siang: awan, burung, dan kelopak bunga di pemandangan yang sama. */
const Scene = memo(({ day }: { day: boolean }) =>
  day ? (
    <div id="scene" className="day" aria-hidden="true">
      <div id="sky">
        <div className="sun" />
        <div className="clouds" />
        <div className="birds">
          <i />
          <i />
          <i />
        </div>
        <div className="land" />
        {PETALS.map((style, i) => (
          <b key={i} className="petal" style={style} />
        ))}
      </div>
    </div>
  ) : (
    <div id="scene" aria-hidden="true">
      <div id="sky" />
      <div id="stars">
        {STARS.map((style, i) => (
          <i key={i} style={style} />
        ))}
        <b />
        <b />
      </div>
    </div>
  )
)
const FRAME = 1000 / 10
/**
 * Gerakan latar dijalankan 10 gambar per detik, dan berhenti saat jendela tidak dilihat.
 * Tanpa ini WebKit menggambar ulang seluruh pemandangan 60 kali per detik, berat di komputer tanpa GPU.
 */
function useCalmMotion(on: boolean) {
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => {
      const moving = document.hasFocus()
      for (const root of document.querySelectorAll('#scene, #welcome'))
        for (const animation of root.getAnimations({ subtree: true })) {
          if (animation.effect?.getTiming().iterations !== Infinity) continue
          if (animation.playState !== 'paused') animation.pause()
          if (moving) animation.currentTime = Number(animation.currentTime ?? 0) + FRAME
        }
    }, FRAME)
    return () => clearInterval(timer)
  }, [on])
}

function Welcome({ typing }: { typing: boolean }) {
  const { prefs, info } = useApp()
  return (
    <section id="welcome" className={typing ? 'typing' : ''}>
      <Button
        action="pet" label={t('Sapa Pi')} cls="petBtn"
        onClick={(e) => {
          if (!isStill())
            e.currentTarget.animate(
              [{ transform: 'translateY(0)' }, { transform: 'translateY(-11px) rotate(-6deg)' }, { transform: 'none' }],
              { duration: 380 }
            )
          toast(tr('Miaw! Ketik / untuk melihat prompt favoritmu.'))
        }}
      >
        <Mascot />
      </Button>
      <h1>
        {t(isLight() ? 'Selamat siang,' : 'Selamat malam,')} <em>{prefs.name || info?.userName}</em>
      </h1>
    </section>
  )
}

// ---------- kolom pesan ----------
const readImage = (file: File) =>
  new Promise<Attachment>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ kind: 'image', name: file.name, mimeType: file.type, data: String(reader.result).split(',')[1] })
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
async function addPasted(files: File[]) {
  const images = files.filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type))
  if (images.length < files.length) toast(tr('Untuk file selain gambar, seret ke jendela atau pakai tombol Tambah.'))
  if (images.length) addAttachments(await Promise.all(images.map(readImage)))
}

interface Command {
  name: string
  description: string
  /** Isi prompt tersimpan tanpa argumen, langsung masuk ke draf. */
  body?: string
}
function commandsOf(tab: Tab): Command[] {
  const saved = getState().prompts.map((p) => ({ name: p.name, description: p.text, body: /\$[\d@{A]/.test(p.text) ? undefined : p.text }))
  const names = new Set(saved.map((p) => p.name))
  return [
    ...saved,
    ...tab.commands.filter((c) => !names.has(c.name)).map((c) => ({ name: c.name, description: c.description ?? '' })),
    { name: 'compact', description: t('Ringkas percakapan agar hemat konteks') },
    { name: 'new', description: t('Mulai percakapan baru') }
  ]
}
const matching = (tab: Tab, typed: string) => commandsOf(tab).filter((c) => c.name.toLowerCase().includes(typed.toLowerCase()))
function applyCommand(command: Command) {
  closeFloat()
  fillDraft(command.body ?? `/${command.name} `)
}
function CommandMenu() {
  const tab = current()!
  const typed = /^\/(\S*)$/.exec(tab.draft)?.[1] ?? ''
  return (
    <>
      <Cap>{t('Perintah')}</Cap>
      {matching(tab, typed).slice(0, 60).map((c) => (
        <Option key={c.name} action="use" icon="slash" text={`/${c.name}${c.description ? `  ·  ${c.description}` : ''}`} onClick={() => applyCommand(c)} />
      ))}
      <hr />
      <Option action="page:8" icon="gear" text={t('Kelola prompt')} onClick={() => openPage(8)} />
    </>
  )
}

function Composer({ tab }: { tab: Tab }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const { prefs, rules, models, float, info } = useApp()
  const empty = !hasMessages(tab) && !tab.session
  const busy = isBusy(tab)
  useLayoutEffect(() => {
    const el = area.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [tab.draft, tab.id, prefs.font, prefs.width])
  const menuOpen = !!float && float.anchor === area.current
  const modelLabel = tab.model && models.length ? modelName(tab.model) : t(tab.ready ? 'Pilih model' : 'Memuat…')
  return (
    <div id="dock">
      {Object.entries(tab.chat.widgets).map(([key, lines]) => (
        <pre className="widget" key={key}>
          {lines.join('\n')}
        </pre>
      ))}
      {tab.chat.queue.map((message, i) => (
        <p className="queued" key={i}>
          <Icon name="clock" size={14} /> {t('Antre')} · {message}
        </p>
      ))}
      <div
        id="composer" className={tab.draft.trim() ? 'filled' : ''}
      >
        <div id="attachments">
          {tab.attachments.map((a, i) => (
            <Button key={i} action={`removeFile:${i}`} label={`${t('Lepas')} ${a.name}`} cls="chip" onClick={() => removeAttachment(i, tab.id)}>
              {a.kind === 'image' ? <img src={`data:${a.mimeType};base64,${a.data}`} alt="" /> : <Icon name={a.kind === 'code' ? 'code' : 'paper'} size={14} />}
              <Cut>{a.name}</Cut>
              <Icon name="x" size={14} />
            </Button>
          ))}
        </div>
        <textarea
          id="msg" ref={area} rows={2} value={tab.draft}
          placeholder={busy ? t('Beri arahan tambahan selagi Pi bekerja...') : t('Tulis pesan untuk Pi, atau ketik / untuk perintah...')}
          aria-label={t('Pesan untuk Pi')}
          onChange={(e) => {
            setDraft(e.target.value, tab.id)
            const typed = /^\/(\S*)$/.exec(e.target.value)?.[1]
            if (typed !== undefined && matching(tab, typed).length) openFloat(e.currentTarget, () => <CommandMenu />, true)
            else closeFloat()
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files]
            if (!files.length) return
            e.preventDefault()
            void addPasted(files).catch(fail)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (menuOpen && e.key === 'ArrowDown') {
              e.preventDefault()
              document.querySelector<HTMLElement>('#float button')?.focus()
            }
            if (e.key !== 'Enter' || e.shiftKey || !(prefs.enter === 'send' || e.ctrlKey || e.metaKey)) return
            e.preventDefault()
            if (menuOpen) applyCommand(matching(tab, tab.draft.slice(1))[0])
            else void send(tab.id)
          }}
        />
        <div id="controls">
          <Tool
            action="attach" icon="plus" size={20} cls="attach" label={t('Lampirkan file atau gunakan prompt')}
            onClick={(e) =>
              openFloat(e.currentTarget, () => (
                <>
                  <Option action="upload" icon="paper" text={t('Lampirkan file')} onClick={() => (closeFloat(), api.chooseFiles().then((files) => addAttachments(files, tab.id), fail))} />
                  <Option action="commands" icon="slash" text={t('Prompt dan perintah')} onClick={() => fillDraft('/') ?? setTimeout(() => openFloat(area.current!, () => <CommandMenu />, true))} />
                </>
              ))
            }
          />
          <Sep />
          <Button cls="tool permission" action="perms" label={t('Mode izin')} onClick={(e) => openModes(e.currentTarget)}>
            <Icon name="shield" size={16} />
            <span>{t(MODES.find(([mode]) => mode === rules.mode)![1])}</span>
            <Down />
          </Button>
          <Spacer />
          <Button cls="tool model" action="models" label={t('Pilih model')} disabled={!tab.ready} onClick={(e) => openModels(e.currentTarget)}>
            <ModelIcon name={modelLabel} />
            <Cut>{modelLabel}</Cut>
            <Down />
          </Button>
          {tab.levels.length > 1 && models.length > 0 && (
            <Button
              cls="tool think" action="thinking" label={t('Tingkat berpikir')}
              onClick={(e) =>
                openFloat(e.currentTarget, () => (
                  <>
                    <Cap>{t('Tingkat berpikir')}</Cap>
                    {current()!.levels.map((level) => (
                      <Option
                        key={level} action={`chooseThink:${level}`} icon="idea" text={t(LEVELS[level] ?? level)} tick={level === current()!.level}
                        onClick={() => (closeFloat(), pickLevel(level))}
                      />
                    ))}
                  </>
                ))
              }
            >
              <Icon name="idea" size={16} />
              <span>{t(LEVELS[tab.level] ?? tab.level)}</span>
              <Down />
            </Button>
          )}
          <Tool
            action={busy ? 'stop' : 'send'} icon={busy ? 'stop' : 'send'} size={19} cls="send" label={t(busy ? 'Hentikan' : 'Kirim pesan')}
            onClick={() => void (busy ? stop(tab.id) : send(tab.id))}
          />
        </div>
      </div>
      {Object.keys(tab.chat.statuses).length > 0 && <p className="statuses">{Object.values(tab.chat.statuses).join('  ')}</p>}
      {empty && <Below tab={tab} piFound={!!info?.piFound} models={models} />}
    </div>
  )
}

/** Di bawah kolom pesan: aksi cepat, atau langkah yang masih kurang sebelum Pi bisa dipakai. */
function Below({ tab, piFound, models }: { tab: Tab; piFound: boolean; models: Json[] }) {
  if (!piFound)
    return (
      <div id="below" className="setup">
        <p>{t('Pi belum terpasang di komputer ini. Pasang lewat terminal, lalu buka ulang aplikasi.')}</p>
        <code>{INSTALL}</code>
      </div>
    )
  if (!tab.cwd)
    return (
      <div id="below" className="setup">
        <p>{t('Pilih folder proyek supaya Pi tahu tempat bekerja.')}</p>
        <Button action="addProj" cls="primary" onClick={openAddProject}>
          <Icon name="folder" size={16} />
          {t('Pilih folder')}
        </Button>
      </div>
    )
  if (tab.chat.exit) return <Stopped tab={tab} />
  if (tab.ready && !models.length)
    return (
      <div id="below" className="setup">
        <p>{t('Belum ada model. Hubungkan akun, API key, atau model kustom.')}</p>
        <Button action="page:2" cls="primary" onClick={() => openPage(2)}>
          <Icon name="layers" size={16} />
          {t('Hubungkan model')}
        </Button>
      </div>
    )
  return (
    <div id="below">
      {QUICK.map(([icon, title, prompt], i) => (
        <Button key={i} action={`quick:${i}`} cls={`quick q${i}`} onClick={() => fillDraft(t(prompt))}>
          <Icon name={icon} size={17} />
          {t(title)}
        </Button>
      ))}
    </div>
  )
}

export const openFolders = (el: Element) =>
  openFloat(el, () => (
    <>
      <Cap>{t('Folder kerja')}</Cap>
      {getState().projects.map((p) => (
        <Option key={p.path} action="chooseFolder" icon="folder" text={p.name} tick={p.path === current()?.cwd} onClick={() => (closeFloat(), openFolder(p.path))} />
      ))}
      <hr />
      <Option action="addProj" icon="plus" text={t('Tambah proyek')} onClick={openAddProject} />
    </>
  ))
function ContextMenu() {
  const tab = current()!
  const usage = tab.stats?.contextUsage
  const number = (n: number) => n.toLocaleString(getState().prefs.lang)
  return (
    <>
      <Cap>{t('Konteks')}</Cap>
      <p>
        {usage?.tokens ? `${number(usage.tokens)} / ${number(usage.contextWindow)} token` : t('Belum ada konteks yang terpakai.')}
        <br />
        {t('Biaya percakapan')}: US${(tab.stats?.cost ?? 0).toFixed(3)}
      </p>
      {hasMessages(tab) && !isBusy(tab) && <Option action="compact" icon="layers" text={t('Ringkas percakapan')} onClick={() => (closeFloat(), compact(tab.id))} />}
      <Option action="page:9" icon="chart" text={t('Lihat pemakaian')} onClick={() => openPage(9)} />
    </>
  )
}
function StatusBar({ tab }: { tab: Tab }) {
  const percent = Math.min(100, Math.round(tab.stats?.contextUsage?.percent ?? 0))
  return (
    <footer id="status">
      <Button action="folders" cls="tool" label={tab.cwd ? shortPath(tab.cwd) : t('Pilih folder')} onClick={(e) => openFolders(e.currentTarget)}>
        <Icon name="folder" size={16} />
        <Cut>{tab.cwd ? projectName(tab.cwd) : t('Pilih folder')}</Cut>
        <Down />
      </Button>
      {tab.branch && (
        <>
          <Sep />
          <span className="row branch" title={t('Cabang Git')}>
            <Icon name="branch" size={15} />
            <Cut>{tab.branch}</Cut>
          </span>
        </>
      )}
      <Spacer />
      <Button action="usage" cls="tool" label={t('Pemakaian konteks')} onClick={(e) => openFloat(e.currentTarget, () => <ContextMenu />)}>
        <span className="ring" style={{ '--pct': `${percent}%` } as React.CSSProperties} />
        {percent}% {t('konteks')}
      </Button>
    </footer>
  )
}

// ---------- pertanyaan dari extension ----------
function ExtensionDialog({ request, onAnswer }: { request: Json; onAnswer: (answer: Json) => void }) {
  const [value, setValue] = useState<string>(request.prefill ?? '')
  const cancel = () => onAnswer(request.method === 'confirm' ? { confirmed: false } : { cancelled: true })
  return (
    <Form
      action="answer" submit={request.method === 'confirm' ? t('Ya') : t('Kirim')} disabled={request.method === 'select' && !value} onCancel={cancel}
      onSubmit={() => onAnswer(request.method === 'confirm' ? { confirmed: true } : { value })}
    >
      {request.message && <p className="pre">{request.message}</p>}
      {request.method === 'select' &&
        request.options.map((o: string) => <Option key={o} action="pick" text={o} tick={o === value} onClick={() => setValue(o)} />)}
      {request.method === 'input' && <Field label={t('Jawaban')} placeholder={request.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />}
      {request.method === 'editor' && (
        <Field label={t('Teks')}>
          <textarea value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      )}
    </Form>
  )
}
/** Buka pertanyaan extension milik tab aktif sebagai dialog, satu per satu. */
function useExtensionDialogs(tab?: Tab) {
  const request = tab?.chat.dialogs[0]
  useEffect(() => {
    if (!tab || !request) return
    let answered = false
    const answer = (value: Json) => {
      if (answered) return
      answered = true
      respond(tab.id, request.id, value)
      closeModal()
    }
    openModal(request.title || t('Pertanyaan dari extension'), <ExtensionDialog request={request} onAnswer={answer} />, () => answer({ cancelled: true }))
  }, [tab?.id, request?.id])
}

// ---------- layar terbagi ----------
function Pane({ tab, split }: { tab: Tab; split: boolean }) {
  const { active, models } = useApp()
  const talking = hasMessages(tab) || !!tab.session
  const focus = () => focusPane(tab.id)
  return (
    <section
      className={`pane ${tab.id === active ? 'focus' : ''}`} aria-label={split ? titleOf(tab) : undefined}
      onPointerDownCapture={focus} onFocusCapture={focus} onClickCapture={focus}
    >
      {split && (
        <div className="paneHead">
          {activity(tab) ?? <Icon name={talking ? 'chat' : 'edit'} size={15} />}
          <Cut>{titleOf(tab)}</Cut>
          <Spacer />
          <Tool action="closePane" icon="x" size={15} label={t('Tutup sisi ini')} onClick={() => closePane(tab.id)} />
        </div>
      )}
      <div id="center" className={talking ? 'talking' : ''}>
        <Scene day={isLight()} />
        <div id="studio">
          <Welcome typing={!!tab.draft} />
          {talking && (
            <Guard key={tab.id}>
              <Thread tab={tab} models={models} />
            </Guard>
          )}
          <Composer tab={tab} />
        </div>
        <StatusBar tab={tab} />
      </div>
    </section>
  )
}
function Panes({ shown }: { shown: Tab[] }) {
  const [left, setLeft] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const resize = (percent: number) => setLeft(Math.min(70, Math.max(30, percent)))
  const split = shown.length > 1
  return (
    <div id="panes" ref={box} className={split ? 'split' : ''} style={{ '--left': `${left}%` } as React.CSSProperties}>
      <Pane key="kiri" tab={shown[0]} split={split} />
      {split && (
        <>
          <div
            className="divider2" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('Geser pembatas')} aria-valuenow={Math.round(left)}
            onDoubleClick={() => setLeft(50)}
            onKeyDown={(e) => (e.key === 'ArrowLeft' ? resize(left - 2) : e.key === 'ArrowRight' && resize(left + 2))}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              const r = box.current!.getBoundingClientRect()
              resize(((e.clientX - r.left) / r.width) * 100)
            }}
          />
          <Pane key="kanan" tab={shown[1]} split />
        </>
      )}
    </div>
  )
}

// ---------- papan ketik ----------
function onKey(e: KeyboardEvent) {
  const { float, modal, page, drawer, panel, prefs, tabs, active } = getState()
  if (isTerminalKey(e) && !modal && page === null) {
    e.preventDefault()
    return e.shiftKey ? newTerminal() : toggleTerminal()
  }
  // Selama mengetik di terminal, tombol lain (Esc, Ctrl+W, Ctrl+K, …) milik program di dalamnya.
  if (inTerminal(e.target) && !(e.ctrlKey && e.key === 'Tab')) return
  // Di editor, yang sudah dipakai editornya selesai di sana, dan Esc tidak menghentikan Pi.
  if (e.target instanceof Element && e.target.closest('.cm-editor') && (e.defaultPrevented || (e.key === 'Escape' && !float))) return
  if (e.key === 'Escape') {
    if (float) {
      e.preventDefault()
      const { anchor } = float
      closeFloat()
      ;(anchor as HTMLElement).focus?.()
    } else if (modal || page !== null) return
    else if (drawer) set({ drawer: false })
    else if (panel) set({ panel: '' })
    else if (current()?.chat.running) void stop()
    return
  }
  if (modal) return
  const index = prefs.keys.indexOf(combo(e))
  if (index >= 0) {
    e.preventDefault()
    if (page !== null) return index === 2 ? set({ page: null }) : undefined
    return [() => newTab(), () => openHistory(), () => openPage(0)][index]()
  }
  if (page !== null || !e.ctrlKey || e.altKey) return
  const at = tabs.findIndex((tab) => tab.id === active)
  if (e.shiftKey && e.code === 'KeyB') toggleBrowser()
  else if (e.key === 'p') findFile()
  else if (e.key === 's') saveShown()
  else if (e.key === 't') newTab()
  else if (e.key === 'w') askClose(tabs[at])
  else if (e.key === 'b') toggleSide()
  else if (e.key === '\\') {
    const { panes } = getState()
    const other = tabs.find((tab) => tab.id !== active)
    if (panes.length > 1) closePane(panes.find((id) => id !== active)!)
    else if (other) splitWith(other.id)
    else openBeside()
  }
  else if (e.key === 'Tab') switchTo(tabs[(at + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length].id)
  else if (/^[1-9]$/.test(e.key) && tabs[+e.key - 1]) switchTo(tabs[+e.key - 1].id)
  else return
  e.preventDefault()
}

export function App() {
  const { info, tabs, active, panes, drawer, panel, terminalOpen, browserOpen, prefs, page } = useApp()
  const [error, setError] = useState('')
  const tab = tabs.find((x) => x.id === active)
  const shown = panes.flatMap((id) => tabs.find((x) => x.id === id) ?? [])
  useEffect(() => {
    listenBrowser()
    boot().then(restoreDrafts).catch((e) => setError(errorText(e)))
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  useLayoutEffect(() => void document.body.classList.toggle('drawer', drawer), [drawer])
  useExtensionDialogs(tab?.chat.dialogs.length ? tab : (shown.find((x) => x.chat.dialogs.length) ?? tab))
  const dropping = useDrop()
  const welcoming = shown.some((x) => !hasMessages(x) && !x.session)
  useCalmMotion(welcoming && page === null && prefs.motion)
  if (error) return <p className="blocked fatal">{error}</p>
  if (!info || !tab || !shown.length) return null
  return (
    <>
      <div id="app" key={prefs.lang}>
        <Button action="side" label={t('Tutup panel')} cls="scrimButton" onClick={toggleSide} />
        <Sidebar />
        <main>
          <Tabs />
          <div id="work">
            <div id="stage">
              <Panes shown={shown} />
              {terminalOpen && <TerminalPanel />}
            </div>
            {browserOpen && <Browser hidden={!!dropping} />}
            <aside id="panel" hidden={!panel}>
              {panel && <Panel key={tab.id} tab={tab} />}
            </aside>
          </div>
        </main>
      </div>
      <DragLayer />
      {dropping && (
        <div id="dropHint">
          <div>
            <Icon name="paper" size={28} />
            {t(dropping === 'view' ? 'Lepas untuk melihat' : 'Lepas untuk melampirkan')}
          </div>
        </div>
      )}
      <Prefs />
      <Overlays />
    </>
  )
}
