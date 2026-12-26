// Panel terminal di bawah ruang kerja. Shell-nya berjalan di Rust; xterm.js menggambarnya di sini.
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal as Screen, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useLayoutEffect, useRef, useState } from 'react'
import { api, errorText, folderName } from './api'
import { openLink } from './viewer'
import { t } from './i18n'
import { current, fail, focusComposer, getState, isLight, refreshBranch, set, setPrefs, useApp } from './store'
import { Button, Cut, Icon, Spacer, Tool } from './ui'

interface Live {
  screen: Screen
  fit: FitAddon
  /** Elemen milik terminal ini. Dipindah-pindah, tidak pernah dibuat ulang, supaya riwayatnya utuh. */
  box: HTMLDivElement
  started: boolean
  typed: boolean
  ended: boolean
  /** Ketikan yang menunggu dikirim. */
  input: string
  sending: boolean
}
const live = new Map<string, Live>()

const DARK: ITheme = {
  black: '#2b2b38', red: '#f78c9a', green: '#8fdcb0', yellow: '#f2cf8d', blue: '#8fb8ff', magenta: '#c9a6ff', cyan: '#85d7e6', white: '#d2d1e0',
  brightBlack: '#77768c', brightRed: '#ffabb5', brightGreen: '#aeeec8', brightYellow: '#ffe2ae', brightBlue: '#b3d0ff', brightMagenta: '#dcc4ff', brightCyan: '#aceaf4', brightWhite: '#ffffff'
}
const LIGHT: ITheme = {
  black: '#1d1c29', red: '#b42942', green: '#1d7a4c', yellow: '#8a5a00', blue: '#2458c5', magenta: '#7a3fc4', cyan: '#0d7285', white: '#706d82',
  brightBlack: '#626073', brightRed: '#cf3450', brightGreen: '#238a57', brightYellow: '#9c6800', brightBlue: '#3069de', brightMagenta: '#8d4fdb', brightCyan: '#12849a', brightWhite: '#353344'
}
function look() {
  const css = getComputedStyle(document.body)
  const color = (name: string) => css.getPropertyValue(name).trim()
  const accent = color('--accent')
  return {
    theme: {
      ...(isLight() ? LIGHT : DARK), background: color('--bg'), foreground: color('--text'), cursor: accent, cursorAccent: color('--bg'),
      selectionBackground: `${accent}55`
    },
    minimumContrastRatio: isLight() ? 4.5 : 1,
    fontSize: Math.round(getState().prefs.font * 0.875),
    cursorBlink: getState().prefs.motion
  }
}

export const inTerminal = (target: EventTarget | null) => target instanceof Element && !!target.closest('#terminal .xterm')
/** Ctrl+` dan Ctrl+Shift+`, seperti di VS Code. */
export const isTerminalKey = (e: KeyboardEvent) => e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'Backquote'

let listening: Promise<unknown> | undefined
let branchTimer = 0
const listen = () =>
  (listening ??= Promise.all([
    api.onTerminal((id, text, size) => {
      const it = live.get(id)
      it?.screen.write(text, () => void api.drawnTerminal(id, size))
      // Perintah seperti `git switch` mengganti cabang di bilah bawah.
      clearTimeout(branchTimer)
      branchTimer = window.setTimeout(() => refreshBranch(getState().active), 600)
    }),
    api.onTerminalExit((id, code) => {
      const it = live.get(id)
      if (!it) return
      it.ended = true
      // Shell yang langsung gagal dibiarkan terbuka supaya pesannya terbaca.
      if (it.typed || code === 0) closeTerminal(id)
      else it.screen.write(`\r\n\x1b[31m${t('Shell berhenti dengan kode')} ${code}\x1b[0m\r\n`)
    })
  ]))

/** Panggilan ke Rust bisa tiba tidak berurutan, jadi tunggu yang satu selesai sebelum mengirim berikutnya. */
async function flush(id: string, it: Live) {
  if (it.sending) return
  it.sending = true
  while (it.input) {
    const text = it.input
    it.input = ''
    await api.writeTerminal(id, text).catch(fail)
  }
  it.sending = false
}


function create(id: string) {
  const screen = new Screen({ ...look(), fontFamily: 'monospace', lineHeight: 1.2, scrollback: 10_000 })
  const fit = new FitAddon()
  screen.loadAddon(fit)
  screen.loadAddon(new WebLinksAddon((e, url) => (e.ctrlKey || e.metaKey) && openLink(url)))
  const box = document.createElement('div')
  box.className = 'termBox'
  const it: Live = { screen, fit, box, started: false, typed: false, ended: false, input: '', sending: false }
  screen.attachCustomKeyEventHandler((e) => {
    if (isTerminalKey(e) || (e.ctrlKey && e.key === 'Tab')) return false
    if (!e.ctrlKey || !e.shiftKey || e.altKey) return true
    if (e.code === 'KeyC') {
      if (e.type === 'keydown') {
        e.preventDefault()
        if (screen.hasSelection()) void navigator.clipboard.writeText(screen.getSelection()).catch(fail)
      }
      return false
    }
    // Ctrl+Shift+V: biarkan WebKit menempel ke kolom ketik xterm.
    return e.code !== 'KeyV'
  })
  screen.onData((text) => {
    it.typed = true
    if (it.ended) closeTerminal(id)
    else {
      it.input += text
      void flush(id, it)
    }
  })
  let timer = 0
  screen.onResize(({ cols, rows }) => {
    clearTimeout(timer)
    timer = window.setTimeout(() => it.started && void api.resizeTerminal(id, cols, rows), 60)
  })
  live.set(id, it)
  return it
}

/** Pasang ke layar; shell baru dimulai di sini, setelah ukurannya diketahui. */
async function show(id: string, cwd: string, host: HTMLElement) {
  const it = live.get(id) ?? create(id)
  host.replaceChildren(it.box)
  if (!it.screen.element) it.screen.open(it.box)
  resize(it)
  it.screen.focus()
  if (it.started) return
  it.started = true
  try {
    await listen()
    await api.openTerminal(id, cwd, it.screen.cols, it.screen.rows)
    // Ukuran bisa berubah selagi shell dibuka.
    void api.resizeTerminal(id, it.screen.cols, it.screen.rows)
  } catch (e) {
    it.ended = true
    it.screen.write(`\x1b[31m${t(errorText(e))}\x1b[0m\r\n`)
  }
}
function resize(it: Live) {
  if (it.box.clientWidth > 40 && it.box.clientHeight > 20) it.fit.fit()
}

export function newTerminal() {
  const id = crypto.randomUUID()
  const cwd = current()?.cwd ?? ''
  const name = cwd ? folderName(cwd) : 'shell'
  set({ terminals: [...getState().terminals, { id, name, cwd }], terminal: id, terminalOpen: true })
}
function hide() {
  set({ terminalOpen: false })
  focusComposer()
}
export function toggleTerminal() {
  const { terminalOpen, terminals } = getState()
  if (terminalOpen) hide()
  else if (terminals.length) set({ terminalOpen: true })
  else newTerminal()
}
function closeTerminal(id: string) {
  const { terminals, terminal } = getState()
  const index = terminals.findIndex((x) => x.id === id)
  if (index < 0) return
  void api.closeTerminal(id)
  live.get(id)?.screen.dispose()
  live.delete(id)
  const rest = terminals.filter((x) => x.id !== id)
  set({ terminals: rest, terminal: terminal === id ? (rest[Math.min(index, rest.length - 1)]?.id ?? '') : terminal })
  if (!rest.length && getState().terminalOpen) hide()
}

export function TerminalPanel() {
  const { terminals, terminal, prefs } = useApp()
  const [height, setHeight] = useState(prefs.terminalHeight)
  const [full, setFull] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const now = terminals.find((x) => x.id === terminal)

  useLayoutEffect(() => {
    if (now) void show(now.id, now.cwd, host.current!)
  }, [now?.id])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      const it = live.get(getState().terminal)
      if (it) resize(it)
    })
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [])
  const light = isLight()
  useLayoutEffect(() => {
    for (const it of live.values()) Object.assign(it.screen.options, look())
    const it = live.get(getState().terminal)
    if (it) resize(it)
  }, [light, prefs.accent, prefs.font, prefs.motion])

  const room = () => panel.current!.parentElement!.clientHeight
  const limit = (px: number) => Math.round(Math.min(room() - 210, Math.max(110, px)))
  const save = (px: number) => (setHeight(px), setPrefs({ terminalHeight: px }))
  return (
    <section id="terminal" ref={panel} className={full ? 'full' : ''} style={{ height }} aria-label={t('Terminal')}>
      <div
        className="lift" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label={t('Geser tinggi panel')} aria-valuenow={height}
        onDoubleClick={() => save(280)}
        onKeyDown={(e) => (e.key === 'ArrowUp' ? save(limit(height + 20)) : e.key === 'ArrowDown' && save(limit(height - 20)))}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          setFull(false)
          setHeight(limit(panel.current!.getBoundingClientRect().bottom - e.clientY))
        }}
        onPointerUp={() => setPrefs({ terminalHeight: height })}
      />
      <div className="termHead">
        <span>{t('Terminal')}</span>
        {terminals.length === 1 && now && <small title={now.cwd}>{now.name}</small>}
        <Spacer />
        <Tool action="newTerminal" icon="plus" size={16} label={`${t('Terminal baru')} (Ctrl+Shift+\`)`} onClick={newTerminal} />
        <Tool action="closeTerminal" icon="trash" size={16} label={t('Tutup terminal')} onClick={() => closeTerminal(terminal)} />
        <Tool action="growTerminal" icon={full ? 'down' : 'up'} size={16} label={t(full ? 'Kembalikan ukuran' : 'Perbesar panel')} onClick={() => setFull(!full)} />
        <Tool action="hideTerminal" icon="x" size={16} label={`${t('Sembunyikan panel')} (Ctrl+\`)`} onClick={hide} />
      </div>
      <div className="termBody">
        <div className="termHost" ref={host} />
        {terminals.length > 1 && (
          <nav className="termList" aria-label={t('Terminal terbuka')}>
            {terminals.map((x) => (
              <div key={x.id} className={x.id === terminal ? 'on' : ''} onAuxClick={(e) => e.button === 1 && closeTerminal(x.id)}>
                <Button action="pickTerminal" cls="link" title={x.cwd} aria-current={x.id === terminal || undefined} onClick={() => (set({ terminal: x.id }), live.get(x.id)?.screen.focus())}>
                  <Icon name="terminal" size={14} />
                  <Cut>{x.name}</Cut>
                </Button>
                <Tool action="dropTerminal" icon="trash" size={14} label={`${t('Tutup terminal')} ${x.name}`} onClick={() => closeTerminal(x.id)} />
              </div>
            ))}
          </nav>
        )}
      </div>
    </section>
  )
}
