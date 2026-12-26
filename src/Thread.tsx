import { createContext, Fragment, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { api, type FileInfo, type Json } from './api'
import { t, tr } from './i18n'
import { detach, textOf, type Chat, type Decision, type ToolState } from './state'
import { decide, trustSite, fail, fillDraft, modelName, openPage, restart, toast, type Tab } from './store'
import { Button, Icon, Soft, Spacer, Tool } from './ui'
import { useImage } from './Preview'
import { openFile, openImage, openLink } from './viewer'

/** Folder kerja percakapan, untuk jalur file yang ditulis relatif. */
const Folder = createContext('')
function useFile(path: string) {
  const cwd = useContext(Folder)
  const [file, setFile] = useState<FileInfo | null>(null)
  useEffect(() => {
    let live = true
    setFile(null)
    if (path) api.fileInfo(path, cwd).then((file) => live && setFile(file), () => {})
    return () => void (live = false)
  }, [path, cwd])
  return file
}
/** `laporan/hasil.docx` di jawaban Pi bisa diklik bila filenya memang ada. */
function InlineCode({ children }: { children?: ReactNode }) {
  const text = typeof children === 'string' ? children : ''
  const file = useFile(text.length < 300 && /^[^\n<>|*?"]*[^\n<>|*?"/\s]\.\w{1,8}(:\d+)*$/.test(text) && !/^\w+:\/\//.test(text) ? text : '')
  if (!file) return <code>{children}</code>
  return (
    <button type="button" className="fileLink" data-do="openFile" title={t('Lihat file')} onClick={() => void openFile(file.path + (file.line ? `:${file.line}` : ''))}>
      <code>{children}</code>
    </button>
  )
}
const decoded = (text: string) => {
  try {
    return decodeURI(text)
  } catch {
    return text
  }
}
function Embedded({ src = '', alt = '' }: { src?: string; alt?: string }) {
  const file = useFile(/^(https?|data|blob):/.test(src) ? '' : decoded(src))
  const { src: local } = useImage(file?.kind === 'image' ? file : null)
  if (!local) return <img src={src} alt={alt} />
  return (
    <button type="button" className="embedded" title={t('Lihat file')} onClick={() => void openFile(file!.path)}>
      <img src={local} alt={alt} />
    </button>
  )
}
function Link({ href = '', children }: { href?: string; children?: ReactNode }) {
  const cwd = useContext(Folder)
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault()
        if (/^https?:/.test(href)) openLink(href)
        else if (href.startsWith('file:')) void openFile(href)
        else if (href && !/^(#|\w\w+:)/.test(href)) void openFile(decoded(href), cwd)
      }}
    >
      {children}
    </a>
  )
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(tr('Teks disalin'))
  } catch {
    toast(tr('Pilih teks jawaban untuk menyalinnya.'))
  }
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null)
  const className: string = (children as any)?.props?.className ?? ''
  return (
    <div className="codeCard">
      <div className="row">
        <Icon name="code" size={17} />
        {/language-(\S+)/.exec(className)?.[1] ?? t('teks')}
        <Spacer />
        <Tool action="copySnippet" icon="copy" size={15} label={t('Salin kode')} onClick={() => copyText(ref.current?.textContent ?? '')} />
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}
const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  img: ({ src, alt }) => <Embedded src={typeof src === 'string' ? src : ''} alt={alt} />,
  code: ({ className, children }) => (className ? <code className={className}>{children}</code> : <InlineCode>{children}</InlineCode>),
  table: ({ children }) => (
    <div className="table">
      <table>{children}</table>
    </div>
  )
}
const PLUGINS = [remarkGfm]
const address = (url: string) => (/^(file:\/\/|[a-z]:[\\/])/i.test(url) ? url : defaultUrlTransform(url))
const HIGHLIGHT = [rehypeHighlight]
const Part = memo(({ text }: { text: string }) => (
  <Markdown remarkPlugins={PLUGINS} rehypePlugins={HIGHLIGHT} components={components} urlTransform={address}>
    {text}
  </Markdown>
))
/**
 * Potong di tempat yang pasti memisahkan blok Markdown, supaya bagian yang sudah selesai tidak diproses ulang
 * setiap kali jawabannya bertambah: baris kosong yang diikuti paragraf atau judul tanpa indentasi, dan awal blok kode.
 */
export function chunksOf(text: string): string[] {
  // Rujukan tautan, catatan kaki, dan HTML bisa menyambung antarbagian.
  if (text.length < 400 || /^ {0,3}(\[[^\]]+\]:|<)/m.test(text)) return [text]
  const chunks: string[] = []
  let [part, fence, blank] = ['', '', true]
  for (const line of text.split(/(?<=\n)/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = ''
    } else {
      if (blank && part.length > 200 && /^[^\s\-+*>|\d]|^\*\*|^`{3}/.test(line)) {
        chunks.push(part)
        part = ''
      }
      if (mark) fence = mark
    }
    blank = !line.trim()
    part += line
  }
  if (part) chunks.push(part)
  return chunks
}
/** `cwd` hanya untuk teks di luar percakapan, misalnya pratinjau file Markdown. */
export const Prose = memo(({ text, cwd }: { text: string; cwd?: string }) => {
  const outer = useContext(Folder)
  return (
    <Folder.Provider value={cwd ?? outer}>
      <div className="answer prose">
        {chunksOf(text).map((chunk, i) => <Part key={i} text={chunk} />)}
      </div>
    </Folder.Provider>
  )
})

function Images({ content }: { content: unknown }) {
  const images: Json[] = Array.isArray(content) ? content.filter((b) => b?.type === 'image') : []
  if (!images.length) return null
  return (
    <div className="images">
      {images.map((image, i) => {
        const src = `data:${image.mimeType};base64,${image.data}`
        return (
          <button type="button" key={i} data-do="openImage" title={t('Lihat gambar')} onClick={() => openImage(t('Gambar terlampir'), src)}>
            <img src={src} alt={t('Gambar terlampir')} />
          </button>
        )
      })}
    </div>
  )
}

const TOOLS: Record<string, [icon: string, name: string]> = {
  bash: ['terminal', tr('Terminal')],
  powershell: ['terminal', tr('Terminal')],
  read: ['file', tr('Baca')],
  edit: ['code', tr('Edit')],
  write: ['code', tr('Tulis')],
  grep: ['search', tr('Cari')],
  find: ['search', tr('Cari file')],
  ls: ['folder', tr('Lihat folder')],
  browser: ['globe', tr('Browser')]
}
const isShell = (name: string) => name === 'bash' || name === 'powershell'
const BROWSER: Record<string, string> = {
  open: tr('Buka'), read: tr('Baca halaman'), click: tr('Klik'), type: tr('Ketik'), select: tr('Pilih'), press: tr('Tekan tombol'),
  hover: tr('Arahkan mouse'), drag: tr('Geser'), tabs: tr('Lihat daftar tab'), tab: tr('Pindah tab'),
  scroll: tr('Gulir'), back: tr('Kembali'), wait: tr('Tunggu'), screenshot: tr('Potret halaman'), handoff: tr('Minta bantuanmu')
}
/** Tindakan browser dalam bahasa pengguna. `label` adalah nama elemen yang dituju, diketahui saat izin diminta. */
function browserStep(args: Json, label?: string) {
  const { action } = args
  const text = action === 'type' || action === 'select' ? `“${args.text ?? ''}”` : action === 'press' || action === 'scroll' || action === 'handoff' ? args.text : /^(click|hover|drag)$/.test(action) && !args.ref && args.x !== undefined ? `(${Math.round(args.x)}, ${Math.round(args.y)})` : ''
  return [t(BROWSER[action] ?? ''), action === 'open' ? args.url : text, label && `→ “${label}”`, args.submit && `+ ${t('Enter')}`].filter(Boolean).join(' ')
}
function targetOf(name: string, args: Json): string {
  if (isShell(name)) return ''
  if (name === 'browser') return browserStep(args)
  if (name === 'grep' || name === 'find') return args.pattern ?? ''
  if (name in TOOLS) return args.path ?? (name === 'ls' ? '.' : '')
  return ''
}
function diffOf(name: string, args: Json, result?: Json): string | undefined {
  if (result?.details?.diff) return result.details.diff
  if (name === 'write') return String(args.content ?? '').replace(/\n$/, '').replace(/^/gm, '+ ')
  if (name === 'edit' && Array.isArray(args.edits))
    return args.edits
      .map((e: Json) => `${String(e.oldText).replace(/^/gm, '- ')}\n${String(e.newText).replace(/^/gm, '+ ')}`)
      .join('\n\n')
}
const Diff = ({ text }: { text: string }) => (
  <pre className="diff">
    {text.split('\n').map((line, i) => (
      <div key={i} className={line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : ''}>
        {line || ' '}
      </div>
    ))}
  </pre>
)

/** Gaya, nama, dan alasan. "Diizinkan" hanya soal izin; hasil jalan punya status sendiri. */
export const DECISIONS: Record<Exclude<Decision, 'empty'>, [style: string, name: string, reason: string]> = {
  denied: ['blocked', tr('Ditolak'), tr('Ada di daftar selalu ditolak.')],
  allowed: ['allowed', tr('Diizinkan'), tr('Cocok dengan perintah yang selalu boleh.')],
  edits: ['allowed', tr('Diizinkan'), tr('Mode izinkan edit aktif.')],
  auto: ['allowed', tr('Diizinkan'), tr('Mode otomatis aktif.')],
  query: ['query', tr('Perlu izin'), tr('Perintah ini belum diizinkan.')],
  once: ['allowed', tr('Diizinkan sekali'), tr('Aturan izin tetap sama.')],
  rejected: ['blocked', tr('Ditolak'), tr('Permintaan ini kamu tolak.')]
}
export const STATUS_ICON: Record<string, string> = { allowed: 'check', blocked: 'x', query: 'shield' }

const ToolCard = memo((props: { tab: string; call: Json; state?: ToolState; decision?: Decision; approval?: Json; stopped?: boolean; folded?: boolean }) => {
  const { call, state, decision, approval } = props
  const args = call.arguments ?? {}
  const cwd = useContext(Folder)
  const [icon, name] = TOOLS[call.name] ?? ['blocks', call.name || tr('Menyiapkan tindakan…')]
  const refused = decision === 'denied' || decision === 'rejected'
  const diff = diffOf(call.name, args, refused ? undefined : state?.result)
  const output = refused ? '' : textOf(state?.result?.content)
  const main = isShell(call.name) || diff !== undefined || args.action === 'screenshot'
  const [open, setOpen] = useState<boolean | null>(null)
  const shown = !!approval || (open ?? (main && !props.folded))
  const done = !!state && !state.running
  let status: [style: string, name: string] | null = null
  if (approval) status = ['query', t('Perlu izin')]
  else if (refused) status = ['blocked', t('Ditolak')]
  else if (done) status = state.isError ? ['blocked', t('Gagal')] : ['allowed', t('Selesai')]
  else if (decision && decision !== 'empty') status = [DECISIONS[decision][0], t(DECISIONS[decision][1])]
  const count = (sign: string) => diff!.split('\n').filter((line) => line[0] === sign).length
  const site: string | undefined = approval?.about?.site
  const reason = approval ? 'query' : (decision === 'allowed' && call.name !== 'browser') || (decision === 'once' && !done) || refused ? decision : null
  return (
    <>
      <div className={`codeCard toolCard ${isShell(call.name) ? 'terminalResult' : ''} ${shown ? '' : 'folded'}`}>
        <div className="row">
          <button type="button" className="toolHead" data-do="fold" aria-expanded={shown} onClick={() => setOpen(!shown)}>
            {!done && !approval && !refused && !props.stopped ? <span className="spinner" /> : <Icon name={icon} size={17} />}
            <span>{t(name)}</span>
            <code className="cut">{targetOf(call.name, args) || (shown || !isShell(call.name) ? '' : args.command)}</code>
          </button>
          <Spacer />
          {diff !== undefined && !refused && (
            <>
              {count('+') > 0 && <span className="allowed">+{count('+')}</span>}
              {count('-') > 0 && <span className="blocked">−{count('-')}</span>}
            </>
          )}
          {!!state?.ms && state.ms >= 1000 && <small>{(state.ms / 1000).toFixed(1)} {t('dtk')}</small>}
          {status && (
            <span className={`row status ${status[0]}`}>
              <Icon name={STATUS_ICON[status[0]]} size={15} />
              {status[1]}
            </span>
          )}
          {done && !state.isError && !refused && args.path && /^(read|write|edit)$/.test(call.name) && (
            <Tool action="openFile" icon="eye" size={16} label={t('Lihat file')} onClick={() => void openFile(args.path, cwd)} />
          )}
          {shown && (
            <Tool
              action="copySnippet" icon="copy" size={15} label={t('Salin kode')}
              onClick={() => copyText(isShell(call.name) ? args.command : (diff ?? (output || JSON.stringify(args, null, 2))))}
            />
          )}
        </div>
        {shown &&
          (isShell(call.name) ? (
            <pre>
              <span className="dollar">$ </span>
              {args.command}
              {output && `\n${output}`}
            </pre>
          ) : diff !== undefined ? (
            <>
              <Diff text={diff} />
              {state?.isError && output && <pre className="plainText blocked">{output}</pre>}
            </>
          ) : (
            <pre className="plainText">
              {approval?.about ? `${browserStep(args, approval.about.label)}\n${t('Situs')}: ${site}` : call.name in TOOLS ? output || '…' : `${JSON.stringify(args, null, 2)}${output && `\n\n${output}`}`}
            </pre>
          ))}
        {shown && <Images content={state?.result?.content} />}
      </div>
      {reason && <span className="sub">{t(isShell(call.name) ? DECISIONS[reason][2] : reason === 'query' ? 'Tindakan ini belum diizinkan.' : DECISIONS[reason][2])}</span>}
      {approval && (
        <div className="row request">
          <Button cls="primary" action={`approve:${approval.id}`} onClick={() => decide(props.tab, approval.id, true)}>
            {t('Izinkan sekali')}
          </Button>
          {site && (
            <Soft action={`trust:${approval.id}`} title={t('Pi boleh memakai situs ini tanpa bertanya sampai aplikasi ditutup')} onClick={() => trustSite(props.tab, approval.id, site)}>
              {`${t('Izinkan di')} ${site}`}
            </Soft>
          )}
          <Soft action={`reject:${approval.id}`} onClick={() => decide(props.tab, approval.id, false)}>
            {t('Tolak')}
          </Soft>
          <Soft action="security" onClick={() => openPage(3)}>
            {t('Atur izin')}
          </Soft>
        </div>
      )}
    </>
  )
})

function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false)
  if (!text.trim() && !live) return null
  return (
    <div className="thinking">
      <button type="button" data-do="reasoning" className={live ? 'loading' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="idea" size={16} />
        {live ? t('Pi sedang berpikir…') : t('Proses berpikir')}
        <Icon name={open ? 'down' : 'right'} size={14} />
      </button>
      {open && <div>{text}</div>}
    </div>
  )
}

/** Selain jawaban asisten: perintah pengguna, ringkasan percakapan, dan pesan extension. */
const Other = memo(({ message, tab }: { message: Json; tab: string }) => {
  switch (message.role) {
    case 'bashExecution':
      return (
        <ToolCard
          tab={tab} call={{ name: 'bash', arguments: { command: message.command } }}
          state={{ running: false, isError: !!message.exitCode, result: { content: message.output } }}
        />
      )
    case 'compactionSummary':
    case 'branchSummary':
      return (
        <details className="summary">
          <summary>{t('Percakapan sebelumnya diringkas')}</summary>
          <Prose text={message.summary ?? ''} />
        </details>
      )
    default:
      return message.display === false ? null : <Prose text={textOf(message.content)} />
  }
})

/** Satu bagian jawaban. `step` adalah proses kerja yang boleh dilipat di mode ringkas. */
interface Piece {
  key: string
  node: ReactNode
  step?: { call?: Json; state?: ToolState }
}
/** Yang perlu dilihat pengguna tidak pernah dilipat: permintaan izin, penolakan, dan perubahan file yang berhasil. */
const isStep = (call: Json, chat: Chat, asked: boolean) => {
  const decision = chat.decisions[call.id]
  if (asked || decision === 'denied' || decision === 'rejected') return false
  return !/^(edit|write)$/.test(call.name) || !!chat.tools[call.id]?.isError
}
function piecesOf(messages: Json[], chat: Chat, tab: string, brief: boolean): Piece[] {
  return messages.flatMap((message, n): Piece[] => {
    if (message.role === 'toolResult' || (message.role === 'custom' && message.display === false)) return []
    if (message.role !== 'assistant') return [{ key: `${n}`, node: <Other message={message} tab={tab} /> }]
    const content: Json[] = message.content.filter(Boolean)
    const pieces = content.flatMap((block, i): Piece[] => {
      const key = `${n}-${i}`
      if (block.type === 'text') return block.text.trim() ? [{ key, node: <Prose text={block.text} /> }] : []
      if (block.type === 'thinking') {
        const live = message === chat.draft && i === content.length - 1
        return block.thinking?.trim() || live ? [{ key, step: {}, node: <Thinking text={block.thinking} live={live} /> }] : []
      }
      if (block.type !== 'toolCall') return []
      const approval = chat.approvals.find((a) => a.toolCallId === block.id)
      const state = chat.tools[block.id]
      const step = isStep(block, chat, !!approval) ? { call: block, state } : undefined
      return [{ key, step, node: <ToolCard tab={tab} call={block} state={state} decision={chat.decisions[block.id]} approval={approval} stopped={!chat.running} folded={brief && !!step} /> }]
    })
    if (message.stopReason === 'error') pieces.push({ key: `${n}-e`, node: <p className="blocked">{message.errorMessage ?? t('Model gagal menjawab.')}</p> })
    if (message.stopReason === 'aborted') pieces.push({ key: `${n}-a`, node: <p>{t('Respons dihentikan.')}</p> })
    return pieces
  })
}
/** Yang sedang dilakukan, sebagai kalimat. Tool lain memakai namanya sendiri. */
const DOING: Record<string, string> = {
  bash: tr('Menjalankan perintah'), powershell: tr('Menjalankan perintah'), read: tr('Membaca file'), edit: tr('Mengubah file'), write: tr('Menulis file'),
  grep: tr('Mencari di file'), find: tr('Mencari file'), ls: tr('Melihat folder'), browser: tr('Memakai browser')
}
/** Proses kerja yang berurutan jadi satu baris. Saat berjalan, barisnya menyebut yang sedang dikerjakan. */
function Steps({ pieces, live }: { pieces: Piece[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const calls = pieces.flatMap(({ step }) => (step?.call ? [step as { call: Json; state?: ToolState }] : []))
  // Pemikiran tanpa tindakan hanya tampil selama berlangsung; lengkapnya ada di mode lengkap.
  if (!calls.length && !live) return null
  const now = live ? calls.findLast(({ state }) => !state || state.running) : undefined
  const failed = calls.filter(({ state }) => state?.isError).length
  const time = Math.round(calls.reduce((sum, { state }) => sum + (state?.ms ?? 0), 0) / 1000)
  const icons = [...new Set(calls.map(({ call }) => TOOLS[call.name]?.[0] ?? 'blocks'))].slice(0, 4)
  const args = now?.call.arguments ?? {}
  const detail = now && (targetOf(now.call.name, args) || (isShell(now.call.name) ? args.command : ''))
  return (
    <div className={`steps ${live ? 'live' : ''} ${open ? 'open' : ''}`}>
      <button type="button" data-do="steps" aria-expanded={open} title={t(open ? 'Sembunyikan langkah' : 'Lihat langkah')} onClick={() => setOpen(!open)}>
        {live ? (
          <span className="spinner" />
        ) : (
          <span className="toolset">{icons.map((icon) => <i key={icon}><Icon name={icon} size={13} /></i>)}</span>
        )}
        <span className="what">
          {live ? (now ? t(DOING[now.call.name] ?? (now.call.name || tr('Menyiapkan tindakan…'))) : t('Pi sedang berpikir…')) : `${calls.length} ${t(calls.length === 1 ? 'langkah' : 'langkah kerja')}`}
        </span>
        {detail && <code className="cut">{detail}</code>}
        {live && calls.length > 1 && <small className="count">{calls.length}</small>}
        {!live && time > 0 && <small>{time < 60 ? `${time} ${t('dtk')}` : `${Math.floor(time / 60)} ${t('mnt')} ${time % 60} ${t('dtk')}`}</small>}
        {!live && failed > 0 && <small>{failed} {t('gagal')}</small>}
        <Icon name="down" size={14} cls="turn" />
      </button>
      {open && <div className="timeline">{pieces.map(({ key, node }) => <div key={key}>{node}</div>)}</div>}
    </div>
  )
}
/** `active`: Pi masih bekerja, jadi baris proses paling akhir ditampilkan sebagai yang sedang berjalan. */
function Replies({ pieces, brief, active }: { pieces: Piece[]; brief: boolean; active: boolean }) {
  if (!brief) return pieces.map(({ key, node }) => <Fragment key={key}>{node}</Fragment>)
  const groups: Piece[][] = []
  for (const piece of pieces) {
    if (piece.step && groups.at(-1)?.[0].step) groups.at(-1)!.push(piece)
    else groups.push([piece])
  }
  return groups.map((group, i) =>
    group[0].step ? <Steps key={group[0].key} pieces={group} live={active && i === groups.length - 1} /> : <Fragment key={group[0].key}>{group[0].node}</Fragment>
  )
}

interface Turn {
  user: Json | null
  replies: Json[]
}
/** Satu giliran: pesan pengguna beserta semua yang dilakukan Pi sampai pesan berikutnya. Yang tidak berubah tetap objek yang sama. */
function turnsOf(messages: Json[], before: Turn[]) {
  const turns: Turn[] = []
  for (const message of messages) {
    if (message.role === 'user') turns.push({ user: message, replies: [] })
    else if (turns.length) turns.at(-1)!.replies.push(message)
    else turns.push({ user: null, replies: [message] })
  }
  return turns.map((turn, i) => {
    const old = before[i]
    return old && old.user === turn.user && old.replies.length === turn.replies.length && old.replies.every((m, n) => m === turn.replies[n]) ? old : turn
  })
}

function UserMessage({ content }: { content: unknown }) {
  const { text, paths, code } = detach(textOf(content))
  return (
    <div className="user">
      <Images content={content} />
      {paths.length + code.length > 0 && (
        <small>
          {code.map((x, i) => (
            <button type="button" key={i} className="fileLink" data-do="openCodePart" title={x.text} onClick={() => void openFile(`${x.path}:${x.lines.split('-')[0]}`)}>
              {`${x.path.split('/').pop()}:${x.lines}`}
            </button>
          ))}
          {paths.map((path) => (
            <button type="button" key={path} className="fileLink" data-do="openFile" title={path} onClick={() => void openFile(path)}>
              {path.split('/').pop()}
            </button>
          ))}
        </small>
      )}
      {text}
    </div>
  )
}

interface TurnProps {
  turn: Turn
  chat: Chat
  tab: string
  model?: string
  models: Json[]
  last: boolean
  pending: boolean
  orphans: Json[]
  brief: boolean
}
/** Giliran yang sudah lewat hanya digambar lagi bila tool atau izin miliknya berubah. */
const same = (a: TurnProps, b: TurnProps) => {
  if (a.turn !== b.turn || a.last || b.last || a.models !== b.models || a.tab !== b.tab || a.brief !== b.brief) return false
  if (a.chat === b.chat) return true
  if (a.chat.running !== b.chat.running || a.chat.approvals !== b.chat.approvals) return false
  for (const m of a.turn.replies)
    if (m.role === 'assistant') for (const x of m.content) if (x?.type === 'toolCall' && (a.chat.tools[x.id] !== b.chat.tools[x.id] || a.chat.decisions[x.id] !== b.chat.decisions[x.id])) return false
  return true
}
const TurnView = memo(({ turn, chat, tab, models, last, pending, orphans, brief, model: fallback }: TurnProps) => {
  const active = last && (chat.running || pending)
  const answers = turn.replies.filter((m) => m.role === 'assistant')
  const id = (active && chat.draft?.model) || answers.at(-1)?.model || (last && fallback)
  const model = models.find((m) => m.id === id)
  const pieces = piecesOf(active && chat.draft ? [...turn.replies, chat.draft] : turn.replies, chat, tab, brief)
  // Baris proses paling akhir sudah menunjukkan bahwa Pi masih bekerja.
  const shown = brief && !!pieces.at(-1)?.step
  const waiting = active && !shown && !chat.draft?.content?.length && !chat.approvals.length && !Object.values(chat.tools).some((x) => x.running)
  const answer = active ? '' : answers.map((m) => textOf(m.content)).filter((text) => text.trim()).join('\n\n')
  return (
    <article>
      {turn.user && <UserMessage content={turn.user.content} />}
      <div className="by">
        <img src="./pi.svg" alt="" />
        Pi<small>{model ? modelName(model) : id}</small>
      </div>
      <Replies pieces={pieces} brief={brief} active={active && !orphans.length} />
      {orphans.map((a) => (
        <ToolCard key={a.id} tab={tab} call={{ name: a.toolName, arguments: a.input }} approval={a} />
      ))}
      {last && chat.notice && <p>{chat.notice}</p>}
      {waiting && <div className="loading">{t('Pi sedang berpikir…')}</div>}
      {!active && (
        <div className="row replytools">
          {answer && <Tool action="copy" icon="copy" size={16} label={t('Salin')} onClick={() => copyText(answer)} />}
          {turn.user && (
            <Tool action="again" icon="edit" size={16} label={t('Edit pesan')} onClick={() => fillDraft(detach(textOf(turn.user!.content)).text)} />
          )}
        </div>
      )}
    </article>
  )
}, same)

/** Giliran yang digambar saat dibuka, dan tambahannya tiap kali digulir ke atas. */
const [RECENT, MORE] = [16, 8]
const NONE: Json[] = []
/** Mengetik di kotak pesan tidak menyentuh percakapannya. */
export const Thread = memo(
  ({ tab, models, brief }: { tab: Tab; models: Json[]; brief: boolean }) => {
    const { chat, pending } = tab
    const ref = useRef<HTMLDivElement>(null)
    const pinned = useRef(true)
    const rising = useRef(false)
    const last = useRef(0)
    /** Jarak dari bawah yang harus tetap sama setelah pesan lama ditambahkan di atas. */
    const anchor = useRef<number | null>(null)
    const [away, setAway] = useState(false)
    const [first, setFirst] = useState<number | null>(null)
    const toEnd = () => {
      const el = ref.current!
      if (!pinned.current) return
      // Pengguna baru saja menggulir ke atas dan peristiwanya belum sampai: jangan ditarik kembali.
      if (rising.current && el.scrollTop < last.current && el.scrollHeight - el.scrollTop - el.clientHeight >= 2) return
      el.scrollTop = el.scrollHeight
      last.current = el.scrollTop
    }
    useLayoutEffect(() => {
      if (anchor.current !== null) ref.current!.scrollTop = ref.current!.scrollHeight - anchor.current
      anchor.current = null
      toEnd()
    })
    // Kotak pesan yang meninggi memperkecil ruang percakapan.
    useEffect(() => {
      const size = new ResizeObserver(toEnd)
      size.observe(ref.current!)
      return () => size.disconnect()
    }, [])
    const toBottom = () => {
      pinned.current = true
      rising.current = false
      setAway(false)
      setFirst(null)
      toEnd()
    }
    useLayoutEffect(toBottom, [pending !== null])

    const known = useRef<Turn[]>([])
    const done = useMemo(() => (known.current = turnsOf(chat.messages, known.current)), [chat.messages])
    const asked = useMemo<Turn | null>(() => (pending === null ? null : { user: { content: pending }, replies: [] }), [pending])
    const turns = asked ? [...done, asked] : !done.length && (chat.draft || chat.running) ? [{ user: null, replies: [] }] : done
    const start = Math.min(first ?? Infinity, Math.max(0, turns.length - (first === null ? RECENT : 1)))
    const calls = new Set<string>()
    if (chat.approvals.length)
      for (const m of chat.draft ? [...chat.messages, chat.draft] : chat.messages)
        if (m.role === 'assistant') for (const block of m.content) if (block?.type === 'toolCall') calls.add(block.id)
    // Yang terjadi di bawah selagi pengguna membaca bagian atas.
    const seen = useRef(chat.messages.length)
    if (!away) seen.current = chat.messages.length
    const news = !away ? '' : chat.approvals.length ? t('Pi butuh izin') : chat.running ? t('Pi sedang bekerja…') : chat.messages.length > seen.current ? t('Jawaban baru') : ''
    const orphans = chat.approvals.filter((a) => !calls.has(a.toolCallId))
    return (
      <Folder.Provider value={tab.cwd}>
        <div
          id="thread" tabIndex={0} role="log" aria-label={t('Percakapan')} ref={ref}
          onWheel={(e) => void (e.deltaY && (rising.current = e.deltaY < 0))}
          onScroll={(e) => {
            const el = e.currentTarget
            // Ruangnya yang mengecil, bukan pengguna yang naik.
            if (pinned.current && el.scrollTop >= last.current) return toEnd()
            last.current = el.scrollTop
            // Gulir pelan ke atas (touchpad) langsung lepas dari ujung bawah, supaya tidak ditarik kembali.
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < (rising.current ? 2 : 60)
            setAway(!pinned.current)
            if (pinned.current) return setFirst(null)
            if (start > 0 && el.scrollTop < 900 && anchor.current === null) {
              anchor.current = el.scrollHeight - el.scrollTop
              setFirst(Math.max(0, start - MORE))
            } else setFirst(start)
          }}
        >
          {turns.slice(start).map((turn, i) => {
            const last = start + i === turns.length - 1
            return <TurnView key={start + i} turn={turn} chat={chat} tab={tab.id} model={tab.model?.id} models={models} last={last} pending={pending !== null} orphans={last ? orphans : NONE} brief={brief} />
          })}
          {chat.exit && <Stopped tab={tab} />}
        </div>
        {away && (
          <div className="jump">
            <Button action="bottom" label={t('Ke pesan terbaru')} cls={`toBottom ${news ? 'told' : ''}`} onClick={toBottom}>
              {chat.running && <span className="spinner" />}
              {news && <span>{news}</span>}
              <i><Icon name="down" size={17} /></i>
            </Button>
          </div>
        )}
      </Folder.Provider>
    )
  },
  (a, b) => a.models === b.models && a.brief === b.brief && a.tab.id === b.tab.id && a.tab.chat === b.tab.chat && a.tab.pending === b.tab.pending && a.tab.cwd === b.tab.cwd && a.tab.model === b.tab.model
)

export const Stopped = ({ tab }: { tab: Tab }) => (
  <article className="stopped">
    <div className="codeCard">
      <div className="row">
        <Icon name="x" size={17} cls="blocked" />
        {t('Pi berhenti')}
        <Spacer />
        <Soft action="restart" onClick={() => restart(tab.id)}>
          {t('Jalankan lagi')}
        </Soft>
      </div>
      <pre className="plainText">{tab.chat.exit}</pre>
    </div>
  </article>
)
