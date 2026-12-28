// Panel browser: baris tab, bilah alamat, dan isinya. Halaman situs digambar WebView asli yang ditaruh Rust
// di atas kotak `#browserView`; file digambar oleh Preview.tsx.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, type Blocked } from './api'
import { Tree } from './Files'
import { t, tr } from './i18n'
import { Preview } from './Preview'
import { addAttachments, closeFloat, fail, focusComposer, getState, NO_PAGE, openFloat, setPrefs, shortPath, toast, useApp, type BrowserTab } from './store'
import { Button, Cut, Icon, Option, Soft, Tool, FileIcon } from './ui'
import { holdBrowser, activeView, chooseFile, closeView, editable, editFile, fileOf, newView, reloadView, saveWidth, stepView, switchView, toggleBrowser, visit } from './viewer'

const nameOf = (tab: BrowserTab) => fileOf(tab)?.name || tab.page.title || tab.page.url.replace(/^https?:\/\/(www\.)?/, '') || t('Tab baru')
const iconOf = (tab: BrowserTab) => {
  const kind = fileOf(tab)?.kind
  return !kind ? 'globe' : kind === 'image' ? 'image' : kind === 'sheet' ? 'chart' : 'file'
}

/** File dilampirkan apa adanya, situs sebagai tangkapan layar. */
async function attach() {
  const tab = activeView()
  if (!tab) return
  const file = fileOf(tab)
  if (file?.path) addAttachments(await api.attachPaths([file.path]))
  else {
    const data = tab.image ?? (await api.browserPicture(tab.id))
    const name = `${nameOf(tab).replace(/[/\\]/g, ' ').trim().slice(0, 40) || 'halaman'}.png`
    const [, mimeType = 'image/png', body = data] = /^data:([^;]+);base64,(.*)$/s.exec(data) ?? []
    addAttachments([{ kind: 'image', name, mimeType, data: body }])
  }
  focusComposer()
}
async function forget() {
  closeFloat()
  await api.browserForget()
  toast(tr('Login dan data situs dihapus.'))
  for (const tab of getState().browserTabs) if (tab.web && tab.page.url) await api.browserDo(tab.id, 'reload')
}

/** WebView asli selalu berada di atas HTML, jadi ia disembunyikan bila ada yang perlu tampil di tempat yang sama. */
function usePlace(view: React.RefObject<HTMLDivElement | null>, hidden: boolean) {
  const { page, modal, float, drawer, notice } = useApp()
  const placed = useRef('')
  useLayoutEffect(() => {
    const place = () => {
      const tab = activeView()
      const r = view.current!.getBoundingClientRect()
      // Pemberitahuan muncul di tengah percakapan, bukan di atas halaman.
      const chat = document.querySelector('#stage')!.getBoundingClientRect()
      if (chat.right <= r.left + 1) document.body.style.setProperty('--notice', `${Math.round(chat.left + chat.width / 2)}px`)
      else document.body.style.removeProperty('--notice')
      const overlaps = (query: string) => {
        const x = document.querySelector(query)?.getBoundingClientRect()
        return !!x && x.width > 0 && x.left < r.right && x.right > r.left && x.top < r.bottom && x.bottom > r.top
      }
      const covered = hidden || !!tab?.page.blocked || page !== null || !!modal || drawer || document.body.classList.contains('dragging') || (!!float && overlaps('#float')) || (!!notice && overlaps('#notice'))
      const area = covered || !tab?.web || !tab.page.url ? null : [Math.round(r.left), Math.round(r.top), Math.round(r.right) - Math.round(r.left), Math.round(r.bottom) - Math.round(r.top)]
      const id = tab?.web ? tab.id : null
      const key = JSON.stringify([id, area])
      if (key === placed.current) return
      placed.current = key
      void api.browserPlace(id, area)
    }
    place()
    // Menu dan pemberitahuan menghitung letaknya setelah digambar.
    const frame = requestAnimationFrame(place)
    const sizes = new ResizeObserver(place)
    for (const el of [view.current!, document.querySelector('#stage')!, document.querySelector('#work')!]) sizes.observe(el)
    const drags = new MutationObserver(place)
    drags.observe(document.body, { attributeFilter: ['class'] })
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      drags.disconnect()
    }
  })
  useEffect(() => () => {
    document.body.style.removeProperty('--notice')
    void api.browserPlace(null, null)
  }, [])
}

const REASONS: Record<string, string> = {
  unknown: tr('Sertifikatnya buatan sendiri, atau dari penerbit yang tidak dikenal.'),
  name: tr('Sertifikatnya dibuat untuk alamat lain.'),
  expired: tr('Sertifikatnya sudah kedaluwarsa.'),
  early: tr('Sertifikatnya belum berlaku. Periksa juga jam komputermu.'),
  weak: tr('Sertifikatnya memakai enkripsi yang sudah tidak aman.'),
  revoked: tr('Sertifikatnya sudah dicabut penerbitnya, jadi tidak bisa diizinkan.'),
  invalid: tr('Sertifikatnya tidak bisa diperiksa.')
}
/** Halaman yang ditahan karena sertifikatnya. Hanya pengguna yang bisa mengizinkannya, bukan Pi. */
function Certificate({ tab, blocked }: { tab: string; blocked: Blocked }) {
  const { site, reasons, fingerprint, local, changed } = blocked
  const risky = changed || !local
  return (
    <div className={`certificate ${risky ? 'risky' : ''}`} role="alert">
      <i className="seal"><Icon name="shield" size={26} /></i>
      <h2>{t(changed ? 'Sertifikat situs ini berubah' : 'Sertifikat situs ini tidak dikenal')}</h2>
      <code>{site}</code>
      <p>
        {t(
          changed ? 'Sertifikatnya berbeda dari yang dulu kamu izinkan. Lanjutkan hanya bila kamu tahu sertifikatnya memang diganti.'
          : local ? 'Ini wajar untuk perangkat di jaringanmu sendiri, seperti Proxmox, router, atau NAS.'
          : 'Situs di internet seharusnya punya sertifikat yang sah. Bisa jadi ada yang menyadap, jadi jangan masukkan sandi di sini.'
        )}
      </p>
      <div className="row">
        <Soft action="certificateBack" onClick={() => void api.browserDo(tab, 'back')}>{t('Batal')}</Soft>
        {!reasons.includes('revoked') && (
          <Button action="certificateAllow" cls={risky ? 'soft' : 'primary'} onClick={() => void api.browserCertificate(tab, fingerprint).catch(fail)}>{t('Tetap buka')}</Button>
        )}
      </div>
      <details>
        <summary data-do="certificateMore">{t('Rincian')}</summary>
        <ul>{reasons.map((reason) => <li key={reason}>{t(REASONS[reason] ?? REASONS.invalid)}</li>)}</ul>
        <p>{t('Sidik jari SHA-256, untuk dicocokkan dengan yang tertera di perangkatnya:')}</p>
        <code>{fingerprint}</code>
        <p>{t('Izinnya hanya untuk alamat dan sertifikat ini. Bisa dicabut dari menu titik tiga.')}</p>
      </details>
    </div>
  )
}

function Strip() {
  const { browserTabs, browserTab, unsaved, prefs } = useApp()
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => void strip.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [browserTab, browserTabs.length])
  return (
    <div className="viewTabs">
      <Tool action="tree" icon="folder" size={16} cls={prefs.tree ? 'on' : ''} label={t('File proyek')} onClick={() => setPrefs({ tree: !prefs.tree })} />
      <div className="strip" role="tablist" aria-label={t('Tab browser')} ref={strip} onWheel={(e) => (strip.current!.scrollLeft += e.deltaY)}>
        {browserTabs.map((tab) => {
          const on = tab.id === browserTab
          return (
            <div
              key={tab.id} className={`viewTab ${on ? 'active' : ''}`} title={nameOf(tab)}
              // Klik tengah menutup, seperti di browser lain.
              onMouseDown={(e) => e.button === 1 && e.preventDefault()} onAuxClick={(e) => e.button === 1 && closeView(tab.id)}
            >
              <button type="button" role="tab" data-do={`view:${tab.id}`} aria-selected={on} onClick={() => switchView(tab.id)}>
                {tab.page.loading ? <span className="spinner" /> : <FileIcon name={tab.file?.name ?? ''} other={iconOf(tab)} size={14} />}
                <Cut>{nameOf(tab)}</Cut>
                {!tab.web && unsaved.includes(tab.file?.path ?? '') && <i className="unsaved" title={t('Belum disimpan')} />}
              </button>
              <Tool action={`closeView:${tab.id}`} icon="x" size={13} label={`${t('Tutup')} ${nameOf(tab)}`} onClick={() => closeView(tab.id)} />
            </div>
          )
        })}
      </div>
      <Tool action="newView" icon="plus" size={16} label={t('Tab baru')} onClick={newView} />
      <i className="sp" />
      <Tool action="closeBrowser" icon="x" size={17} label={t('Tutup panel')} onClick={toggleBrowser} />
    </div>
  )
}

/** Ctrl+T, Ctrl+W, dan Ctrl+Tab milik panel ini selama kursornya di sini. Di dalam halaman, Rust yang meneruskannya. */
function onKeys(e: React.KeyboardEvent) {
  if (!e.ctrlKey || e.altKey) return
  if (e.key === 't') newView()
  else if (e.key === 'w') closeView(getState().browserTab)
  else if (e.key === 'Tab') stepView(e.shiftKey ? -1 : 1)
  else return
  e.preventDefault()
  e.stopPropagation()
}

export function Browser({ hidden }: { hidden: boolean }) {
  const { browserBusy, browserBy, browserHeld, browserReason, prefs } = useApp()
  const tab = activeView()
  const page = tab?.page ?? NO_PAGE
  const file = fileOf(tab)
  const [width, setWidth] = useState(prefs.browserWidth)
  const [typed, setTyped] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const address = useRef<HTMLInputElement>(null)
  usePlace(view, hidden)
  useEffect(() => setTyped(null), [tab?.id])

  const room = () => panel.current!.parentElement!.clientWidth
  const limit = (px: number) => Math.round(Math.max(320, Math.min(room() - 380, px)))
  // Daftar file menambah lebar panel, bukan memakan ruang isinya.
  const extra = prefs.tree ? 200 : 0
  const save = (px: number) => (setWidth(px), saveWidth(px))
  return (
    <section id="browser" ref={panel} className={browserHeld ? 'held' : browserBusy ? 'busy' : ''} style={{ width: width + extra }} aria-label={t('Browser')} onKeyDown={onKeys}>
      <div
        className="pull" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('Geser lebar browser')} aria-valuenow={width}
        onDoubleClick={() => save(limit(560))}
        onKeyDown={(e) => (e.key === 'ArrowLeft' ? save(limit(width + 20)) : e.key === 'ArrowRight' && save(limit(width - 20)))}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setWidth(limit(panel.current!.getBoundingClientRect().right - e.clientX - extra))}
        onPointerUp={() => saveWidth(width)}
      />
      <Strip />
      <form
        className="browserBar"
        onSubmit={(e) => {
          e.preventDefault()
          if (!typed?.trim()) return
          void visit(typed)
          setTyped(null)
          address.current?.blur()
        }}
      >
        <Tool action="browserBack" icon="left" size={17} label={t('Kembali')} disabled={!page.back} onClick={() => api.browserDo(tab!.id, 'back')} />
        <Tool action="browserForward" icon="right" size={17} label={t('Maju')} disabled={!page.forward} onClick={() => api.browserDo(tab!.id, 'forward')} />
        {browserBusy && !browserHeld ? <span className="square"><span className="spinner" role="status" aria-label={t('Pi sedang memakai browser')} title={t('Pi sedang memakai browser')} /></span> : <Tool
          action="browserReload" icon={page.loading ? 'x' : 'reload'} size={16} label={t(page.loading ? 'Hentikan pemuatan' : 'Muat ulang')} disabled={!page.url && !file?.path}
          onClick={() => void reloadView(tab!.id)}
        />}
        {page.excepted && !file && <span className="square excepted" role="img" aria-label={t('Sertifikatnya tidak dikenal, dibuka dengan izinmu')} title={t('Sertifikatnya tidak dikenal, dibuka dengan izinmu')}><Icon name="shield" size={15} /></span>}
        <input
          id="address" ref={address} aria-label={t('Alamat atau kata pencarian')} placeholder={t('Alamat atau kata pencarian')} autoComplete="off" spellCheck={false}
          value={typed ?? (file ? shortPath(file.path) || file.name : page.url)} onChange={(e) => setTyped(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => setTyped(null)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            setTyped(null)
            e.currentTarget.blur()
          }}
        />
        {/* Di baris ini, supaya ukuran halaman tidak berubah tiap Pi mulai dan selesai. */}
        {browserBy && !browserHeld && (
          <Button action="takeOver" cls="takeOver" label={t('Pi sedang memakai browser. Ambil alih kapan saja, misalnya untuk login.')} onClick={() => void holdBrowser(true)}>
            <i className="driverDot" />
            {t('Ambil alih')}
          </Button>
        )}
        <Tool action="browserPicture" icon={file ? 'paper' : 'camera'} size={17} label={t(file ? 'Lampirkan ke pesan' : 'Lampirkan tangkapan layar ke pesan')} disabled={(!page.url && !file) || !!page.blocked} onClick={() => void attach().catch(fail)} />
        <Tool
          action="browserMore" icon="dots" size={17} label={t('Lainnya')}
          onClick={(e) =>
            openFloat(e.currentTarget, () => (
              <>
                <Option action="chooseFile" icon="folder" text={t('Buka file…')} onClick={() => (closeFloat(), void chooseFile())} />
                {!tab?.edit && editable(file) && <Option action="editText" icon="edit" text={t('Edit sebagai teks')} onClick={() => (closeFloat(), editFile(file!))} />}
                {file?.path && <Option action="openCode" icon="code" text={t('Buka di VS Code')} onClick={() => (closeFloat(), api.openCode(file.path, 1).catch(fail))} />}
                {file?.path && <Option action="openOutside" icon="outside" text={t('Buka dengan aplikasi lain')} onClick={() => (closeFloat(), api.openFile(file.path).catch(fail))} />}
                {tab?.web && page.excepted && <Option action="certificateRevoke" icon="shield" text={t('Cabut izin sertifikat situs ini')} onClick={() => (closeFloat(), api.browserCertificate(tab.id, null).catch(fail))} />}
                {tab?.web && page.url && (
                  <>
                    {!file && <Option action="browserOutside" icon="outside" text={t('Buka di browser komputer')} onClick={() => (closeFloat(), api.openUrl(page.url).catch(fail))} />}
                    <Option action="browserInspect" icon="code" text={t('Periksa elemen')} onClick={() => (closeFloat(), api.browserDo(tab.id, 'inspect'))} />
                  </>
                )}
                <Option action="browserForget" icon="trash" text={t('Hapus login situs dan mulai bersih')} onClick={() => void forget().catch(fail)} />
              </>
            ))
          }
        />
        {page.loading && <i className="loadingBar" />}
      </form>
      {browserHeld && (
        <div className="driver" role="status">
          <i className="driverDot" />
          <span>
            <b>{t(browserReason ? 'Pi butuh bantuanmu' : 'Kamu yang memegang browser')}</b>
            <small>{browserReason || t('Pi menunggu sampai kamu kembalikan.')}</small>
          </span>
          <Button action="giveBack" cls="primary" onClick={() => void holdBrowser(false)}>{t(browserReason ? 'Selesai, lanjutkan' : 'Kembalikan ke Pi')}</Button>
        </div>
      )}
      {/* Selalu ada: letaknya dipakai untuk menaruh WebView. */}
      <div className="viewBody">
      {prefs.tree && <Tree />}
      <div id="browserView" ref={view}>
        {tab && !tab.web ? <Preview key={tab.id} tab={tab} /> : tab && page.blocked ? <Certificate key={page.blocked.fingerprint} tab={tab.id} blocked={page.blocked} /> : page.url || page.loading || file ? (
          <>
            <Icon name={tab ? iconOf(tab) : 'globe'} size={34} />
            <p>{tab && nameOf(tab)}</p>
          </>
        ) : (
          <>
            <Icon name="globe" size={34} />
            <p>{t('Buka situs, server lokal, atau file di sini.')}</p>
            <p>{t('Pi juga bisa memakainya. Minta saja, misalnya “buka localhost:3000 dan cek tampilannya”.')}</p>
            <Soft action="chooseFile" icon="folder" onClick={() => void chooseFile()}>{t('Buka file…')}</Soft>
          </>
        )}
      </div>
      </div>
    </section>
  )
}
