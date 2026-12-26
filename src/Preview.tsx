// Isi tab file: gambar, Word, spreadsheet, slide, Markdown, dan teks.
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { api, errorText, type FileInfo, type Sheet } from './api'
import { readDraft } from './drafts'
import { t } from './i18n'
import { fail, type BrowserTab } from './store'
import { Prose } from './Thread'
import { Icon, Soft, Tool } from './ui'
import { openLink, refreshView, setEditing } from './viewer'

const Editor = lazy(() => import('./Editor'))

/** Muat ulang saat file berubah; yang lama tetap tampil sampai yang baru siap. */
function useLoaded<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ value?: T; error?: string }>({})
  useEffect(() => {
    let live = true
    load().then((value) => live && setState({ value }), (e) => live && setState((old) => ({ ...old, error: errorText(e) })))
    return () => void (live = false)
  }, deps)
  return state
}
const Wait = ({ text }: { text: string }) => (
  <div className="previewNote" role="status">
    <span className="spinner" />
    <p>{t(text)}</p>
  </div>
)
const Note = ({ file, text, hint }: { file: FileInfo; text: string; hint?: string }) => (
  <div className="previewNote">
    <Icon name="file" size={34} />
    <b>{file.name}</b>
    <p>{t(text)}</p>
    {hint && <p>{t(hint)}</p>}
    <Soft action="openOutside" icon="outside" onClick={() => void api.openFile(file.path).catch(fail)}>
      {t('Buka dengan aplikasi lain')}
    </Soft>
  </div>
)

/** Kotak gulir dengan zoom. `zoom` kosong berarti pas dengan lebar panel. */
function Zoom({ width, children }: { width: number; children: (zoom: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [zoom, setZoom] = useState<number | null>(null)
  useLayoutEffect(() => {
    const measure = () => setRoom(box.current!.clientWidth)
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(box.current!)
    return () => sizes.disconnect()
  }, [])
  const now = zoom ?? (width && room ? Math.min(1, (room - 32) / width) : 1)
  const to = (next: number) => setZoom(Math.max(0.1, Math.min(8, next)))
  // React memasang wheel sebagai passive, jadi preventDefault tidak berlaku di sana.
  const latest = useRef(now)
  latest.current = now
  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      to(latest.current * (e.deltaY < 0 ? 1.12 : 1 / 1.12))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  return (
    <>
      <div className="previewScroll" ref={box} tabIndex={0}>
        {children(now)}
      </div>
      <div className="zoomBar">
        <Tool action="zoomOut" icon="minus" size={15} label={t('Perkecil')} onClick={() => to(now / 1.25)} />
        <button type="button" data-do="zoomFit" title={t('Pas dengan panel')} onClick={() => setZoom(null)}>
          {Math.round(now * 100)}%
        </button>
        <Tool action="zoomIn" icon="plus" size={15} label={t('Perbesar')} onClick={() => to(now * 1.25)} />
      </div>
    </>
  )
}

const MIME: Record<string, string> = { svg: 'image/svg+xml', jpg: 'image/jpeg', jfif: 'image/jpeg', ico: 'image/x-icon' }
/** Alamat sementara untuk gambar di komputer. */
export function useImage(file: Pick<FileInfo, 'path' | 'modified'> | null) {
  const [state, setState] = useState<{ src?: string; error?: string }>({})
  useEffect(() => {
    if (!file) return
    let live = true
    let made = ''
    const end = file.path.split('.').pop()!.toLowerCase()
    api.fileBytes(file.path).then(
      (bytes) => {
        if (!live) return
        made = URL.createObjectURL(new Blob([bytes], { type: MIME[end] ?? `image/${end}` }))
        setState({ src: made })
      },
      (e) => live && setState({ error: errorText(e) })
    )
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [file?.path, file?.modified])
  return state
}
function Picture({ file, image }: { file: FileInfo; image?: string }) {
  const { src, error } = useImage(image ? null : file)
  const [size, setSize] = useState([0, 0])
  const [broken, setBroken] = useState('')
  const shown = image ?? src
  if (error || (broken && broken === shown)) return <Note file={file} text={error ?? 'Gambar ini tidak bisa ditampilkan.'} />
  if (!shown) return <Wait text="Memuat…" />
  return (
    <Zoom width={size[0]}>
      {(zoom) => (
        <div className="picture">
          <img
            src={shown} alt={file.name} style={size[0] ? { width: size[0] * zoom } : undefined}
            onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} onError={() => setBroken(shown)}
          />
          {size[0] > 0 && <small>{`${size[0]} × ${size[1]}`}</small>}
        </div>
      )}
    </Zoom>
  )
}

/** Digambar di shadow root: gaya dokumen dan gaya aplikasi tidak saling mengganggu. */
function Word({ file }: { file: FileInfo }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ width: number; error?: string } | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [{ renderAsync }, bytes] = await Promise.all([import('docx-preview'), api.fileBytes(file.path)])
        const body = document.createElement('div')
        const styles = document.createElement('div')
        await renderAsync(bytes, body, styles, { inWrapper: true, breakPages: true, renderAltChunks: false, useBase64URL: true })
        if (!live) return
        const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
        const own = document.createElement('style')
        own.textContent = '.docx-wrapper{background:none!important;padding:0!important;gap:16px}.docx-wrapper>section.docx{margin:0!important;box-shadow:0 1px 8px #0004!important;color:#000}'
        root.replaceChildren(styles, own, body)
        setState({ width: Math.max(0, ...[...root.querySelectorAll<HTMLElement>('section.docx')].map((page) => page.offsetWidth)) })
      } catch (e) {
        if (live) setState({ width: 0, error: errorText(e) })
      }
    })()
    return () => void (live = false)
  }, [file.path, file.modified])
  if (state?.error) return <Note file={file} text="Dokumen ini tidak bisa dibaca." hint={state.error} />
  return (
    <>
      {!state && <Wait text="Memuat…" />}
      <Zoom width={state?.width ?? 0}>
        {(zoom) => (
          <div
            className="word" ref={host} style={{ zoom, visibility: state ? 'visible' : 'hidden' }}
            onClick={(e) => {
              const link = e.nativeEvent.composedPath().find((x): x is HTMLAnchorElement => x instanceof HTMLAnchorElement)
              if (!link) return
              e.preventDefault()
              const href = link.getAttribute('href') ?? ''
              if (href.startsWith('#')) host.current!.shadowRoot!.getElementById(href.slice(1))?.scrollIntoView()
              else openLink(href)
            }}
          />
        )}
      </Zoom>
    </>
  )
}

const letters = (n: number): string => (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26))
const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const STEP = 200
function Table({ file }: { file: FileInfo }) {
  const [at, setAt] = useState(0)
  const [rows, setRows] = useState(STEP)
  const { value, error } = useLoaded<Sheet>(() => api.fileSheet(file.path, at), [file.path, file.modified, at])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setRows(STEP)
    box.current?.scrollTo(0, 0)
  }, [at])
  if (error) return <Note file={file} text="Spreadsheet ini tidak bisa dibaca." hint={error} />
  if (!value) return <Wait text="Memuat…" />
  const columns = Math.min(value.columns, 200)
  const cut = value.total > value.rows.length || value.columns > columns
  return (
    <>
      <div
        className="previewScroll sheet" ref={box} tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          if (rows < value.rows.length && el.scrollHeight - el.scrollTop - el.clientHeight < 900) setRows(rows + STEP)
        }}
      >
        {value.rows.length ? (
          <table>
            <thead>
              <tr>
                <th />
                {Array.from({ length: columns }, (_, i) => <th key={i}>{letters(i)}</th>)}
              </tr>
            </thead>
            <tbody>
              {value.rows.slice(0, rows).map((row, y) => (
                <tr key={y}>
                  <th>{y + 1}</th>
                  {Array.from({ length: columns }, (_, x) => <td key={x} className={NUMBER.test(row[x] ?? '') ? 'num' : ''}>{row[x]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="empty">{t('Lembar ini kosong.')}</p>}
      </div>
      {(cut || value.names.length > 1) && (
        <div className="sheetBar">
          {value.names.length > 1 && value.names.map((name, i) => (
            <button type="button" key={i} data-do={`sheet:${i}`} className={i === at ? 'on' : ''} onClick={() => setAt(i)}>{name}</button>
          ))}
          {cut && <small>{`${t('Hanya sebagian yang ditampilkan:')} ${value.rows.length} / ${value.total} ${t('baris')}`}</small>}
        </div>
      )}
    </>
  )
}

function Markdown({ file }: { file: FileInfo }) {
  const { value, error } = useLoaded(() => api.fileText(file.path), [file.path, file.modified])
  if (error) return <Note file={file} text={error} />
  if (!value) return <Wait text="Memuat…" />
  return (
    <div className="previewScroll written pretty" tabIndex={0}>
      <Prose text={readDraft(file.path)?.text ?? value.text} cwd={file.path.replace(/\/[^/]*$/, '') || '/'} />
      {value.cut && <p className="empty">{t('File ini panjang, jadi hanya bagian awalnya yang ditampilkan.')}</p>}
    </div>
  )
}

interface Slide {
  title: string
  lines: string[]
  images: string[]
}
/** Isi slide tanpa tata letaknya, untuk komputer yang tidak punya LibreOffice. */
async function readSlides(path: string): Promise<Slide[]> {
  const [{ default: JSZip }, bytes] = await Promise.all([import('jszip'), api.fileBytes(path)])
  const zip = await JSZip.loadAsync(bytes)
  const xml = async (name: string) => new DOMParser().parseFromString((await zip.file(name)?.async('string')) ?? '<x/>', 'application/xml')
  const all = (from: Document | Element, name: string) => [...from.getElementsByTagNameNS('*', name)]
  const links = async (name: string) => {
    const [folder, file] = [name.replace(/[^/]*$/, ''), name.split('/').pop()]
    const found = all(await xml(`${folder}_rels/${file}.rels`), 'Relationship')
    return new Map(found.map((x) => [x.getAttribute('Id'), new URL(x.getAttribute('Target') ?? '', `http://x/${folder}`).pathname.slice(1)]))
  }
  const attribute = (x: Element, name: string) => [...x.attributes].find((a) => a.localName === name && a.prefix)?.value ?? null
  const order = await links('ppt/presentation.xml')
  const slides: Slide[] = []
  for (const item of all(await xml('ppt/presentation.xml'), 'sldId')) {
    const name = order.get(attribute(item, 'id'))
    if (!name) continue
    const [page, media] = [await xml(name), await links(name)]
    const slide: Slide = { title: '', lines: [], images: [] }
    for (const shape of all(page, 'sp')) {
      const kind = all(shape, 'ph')[0]?.getAttribute('type') ?? ''
      const lines = all(shape, 'p').map((p) => all(p, 't').map((x) => x.textContent).join('')).filter((line) => line.trim())
      if (/title/i.test(kind) && !slide.title) slide.title = lines.join(' ')
      else if (!/sldNum|ftr|dt/.test(kind)) slide.lines.push(...lines)
    }
    for (const row of all(page, 'tr')) slide.lines.push(all(row, 'tc').map((c) => all(c, 't').map((x) => x.textContent).join('')).join(' | '))
    for (const image of all(page, 'blip')) {
      const target = media.get(attribute(image, 'embed')) ?? ''
      const end = target.split('.').pop()!.toLowerCase()
      const data = /^(png|jpe?g|gif|webp|bmp)$/.test(end) ? await zip.file(target)?.async('base64') : undefined
      if (data) slide.images.push(`data:${MIME[end] ?? `image/${end}`};base64,${data}`)
    }
    slides.push(slide)
  }
  return slides
}
const INSTALL = 'Pasang LibreOffice untuk melihatnya persis seperti aslinya.'
function Slides({ file }: { file: FileInfo }) {
  const { value, error } = useLoaded(() => readSlides(file.path), [file.path, file.modified])
  if (error) return <Note file={file} text="Presentasi ini tidak bisa dibaca." hint={INSTALL} />
  if (!value) return <Wait text="Memuat…" />
  return (
    <div className="previewScroll slides" tabIndex={0}>
      <p className="empty">{`${t('Hanya teks dan gambarnya yang ditampilkan.')} ${t(INSTALL)}`}</p>
      {value.map((slide, i) => (
        <section key={i}>
          <small>{i + 1}</small>
          {slide.title && <h2>{slide.title}</h2>}
          {slide.lines.map((line, n) => <p key={n}>{line}</p>)}
          {slide.images.map((src, n) => <img key={n} src={src} alt="" />)}
        </section>
      ))}
    </div>
  )
}

/** `url` tab office yang belum jadi: kosong atau alamat asal selama diubah, 'none' tanpa LibreOffice, selain itu pesan kesalahan. */
function Office({ file }: { file: FileInfo }) {
  if (file.url.startsWith('file://')) return <Wait text="Menyiapkan pratinjau…" />
  if (file.url !== 'none') return <Note file={file} text={file.url} />
  if (/\.(pptx|ppsx|potx)$/i.test(file.name)) return <Slides file={file} />
  return <Note file={file} text="Jenis file ini butuh LibreOffice untuk ditampilkan." hint="Pasang LibreOffice, lalu muat ulang tab ini." />
}

export function Preview({ tab }: { tab: BrowserTab }) {
  const file = tab.file!
  useEffect(() => {
    const timer = setInterval(() => void refreshView(tab.id), 1500)
    return () => clearInterval(timer)
  }, [tab.id])
  return (
    <div id="preview" data-kind={file.kind} className={tab.edit || file.kind === 'text' ? 'editing' : ''}>
      {tab.edit || file.kind === 'text' ? <Suspense fallback={<Wait text="Memuat…" />}><Editor tab={tab} /></Suspense>
        : file.kind === 'image' ? <Picture file={file} image={tab.image} />
        : file.kind === 'docx' ? <Word file={file} />
        : file.kind === 'sheet' ? <Table file={file} />
        : file.kind === 'office' ? <Office file={file} />
        : file.kind === 'markdown' ? <Markdown file={file} />
        : <Note file={file} text="Belum ada pratinjau untuk jenis file ini." />}
      {file.kind === 'markdown' && (
        <div className="zoomBar">
          <button type="button" data-do="mdSource" onClick={() => setEditing(tab.id, !tab.edit)}>{t(tab.edit ? 'Lihat hasil' : 'Edit')}</button>
        </div>
      )}
    </div>
  )
}
