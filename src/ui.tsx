import { Component, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { paths } from './icons'
import { t } from './i18n'
import { PETS, petOf } from './pets'
import { useApp } from './store'

export function Icon({ name, size = 18, cls = '' }: { name: string; size?: number; cls?: string }) {
  return (
    <svg
      width={size} height={size} className={`ic ${cls}`} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === 'dots' ? 3.4 : 1.72} aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
// Warna dan bentuk menurut jenis file, supaya mudah dikenali sekilas.
const FILE_LOOKS: [RegExp, string, string][] = [
  [/\.([cm]?tsx?|d\.ts|css|scss|less|go|sql)$/i, 'code', 'blue'],
  [/\.([cm]?jsx?|py|json[c5]?|lock)$/i, 'code', 'yellow'],
  [/\.(rs|html?|java|kts?|swift|xml|svelte)$/i, 'code', 'orange'],
  [/\.(vue|sh|bash|zsh|fish|lua|c|cc|cpp|h|hpp|cs|php|rb|zig)$/i, 'code', 'green'],
  [/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|mp4|webm|mp3|wav)$/i, 'image', 'pink'],
  [/\.([ct]sv|xlsx?|ods|db|sqlite)$/i, 'chart', 'green'],
  [/\.(md|mdx|docx?|odt|rtf)$/i, 'book', 'blue'],
  [/\.(pdf|pptx?|odp)$/i, 'file', 'orange'],
  [/(^\.|^(dockerfile|makefile)$|\.(ya?ml|toml|ini|conf|env)$)/i, 'sliders', 'dim']
]
export function FileIcon({ name, size = 15, other = 'file' }: { name: string; size?: number; other?: string }) {
  const look = FILE_LOOKS.find(([test]) => test.test(name))
  return <Icon name={look?.[1] ?? other} size={size} cls={look ? `file-${look[2]}` : ''} />
}
const petArt = Object.fromEntries(PETS.map(({ id, art }) => [id, { __html: art }]))
/** Pet pilihan pengguna, atau `id` tertentu di halaman pengaturan. */
export function Mascot({ id }: { id?: string }) {
  const { prefs } = useApp()
  const pet = petOf(id ?? prefs.pet)
  return pet && <span className={`petArt ${pet.id}`} dangerouslySetInnerHTML={petArt[pet.id]} />
}
export const Spacer = () => <i className="sp" />
export const Sep = () => <i className="divider" />
export const Down = () => <Icon name="down" size={14} />
export const Cut = ({ children }: { children: ReactNode }) => <span className="cut">{children}</span>

type Press = ComponentProps<'button'>['onClick']
interface ButtonProps extends Omit<ComponentProps<'button'>, 'action'> {
  /** Nama aksi pada atribut `data-do`, seperti di DESIGN.md. */
  action: string
  label?: string
  cls?: string
}
export function Button({ action, label, cls = '', children, ...rest }: ButtonProps) {
  return (
    <button type="button" data-do={action} title={label} aria-label={label} className={cls} {...rest}>
      {children}
    </button>
  )
}
export function Tool(props: { action: string; icon: string; label: string; cls?: string; size?: number; onClick: Press; disabled?: boolean }) {
  const { icon, size = 18, cls = '', ...rest } = props
  return (
    <Button {...rest} cls={`square ${cls}`}>
      <Icon name={icon} size={size} />
    </Button>
  )
}
/** Baris pilihan di menu dan panel. */
export function Option(props: { action: string; icon?: ReactNode; text: string; extra?: ReactNode; tick?: boolean; cls?: string; onClick: Press }) {
  const { icon, text, extra, tick, cls = '', ...rest } = props
  return (
    <Button {...rest} title={text} cls={`link ${tick ? 'selected ' : ''}${cls}`}>
      {typeof icon === 'string' ? <Icon name={icon} size={17} /> : icon}
      <Cut>{text}</Cut>
      <Spacer />
      {extra}
      {tick && <Icon name="check" size={16} />}
    </Button>
  )
}
export const Cap = ({ children }: { children: ReactNode }) => <div className="cap">{children}</div>
export const Soft = ({ icon, cls = '', children, ...rest }: ButtonProps & { icon?: string }) => (
  <Button {...rest} cls={`soft ${cls}`}>
    {icon && <Icon name={icon} size={16} />}
    {children}
  </Button>
)

export function ModelIcon({ name }: { name: string }) {
  if (!name.startsWith('Claude')) return <Icon name="layers" size={16} />
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} fill="#ec976f" transform={`rotate(${i * 30 + 6},12,12)`} d={`M11 12 10.2 ${i % 3 ? 1 : 3}l2.9 -0.4.2 11.4Z`} />
      ))}
    </svg>
  )
}

// ---------- formulir ----------
export function Field({ label, children, ...input }: { label: string; children?: ReactNode } & ComponentProps<'input'>) {
  return (
    <label className="stack">
      {label}
      {children ?? <input type="text" autoComplete="off" spellCheck={false} {...input} />}
    </label>
  )
}
export function Find(props: ComponentProps<'input'> & { label: string }) {
  const { label, ...input } = props
  return (
    <div className="find">
      <Icon name="search" size={16} />
      <input placeholder={label} aria-label={label} spellCheck={false} {...input} />
    </div>
  )
}
/** Dialog kecil: isi, pesan kesalahan di dekat tombol, Batal di kiri, dan satu aksi. */
export function Form(props: {
  action: string
  submit: string
  danger?: boolean
  disabled?: boolean
  onSubmit: () => unknown
  onCancel: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || props.disabled) return
        setBusy(true)
        setError('')
        try {
          await props.onSubmit()
        } catch (e) {
          if (alive.current) setError(e instanceof Error ? e.message : String(e))
        }
        if (alive.current) setBusy(false)
      }}
    >
      {props.children}
      {error && <p className="formError" role="alert">{t(error)}</p>}
      <div className="row buttons">
        {busy && <span className="spinner" />}
        <Button action="dismiss" cls="soft" onClick={props.onCancel}>
          {t('Batal')}
        </Button>
        <button data-do={props.action} className={props.danger ? 'danger' : 'primary'} disabled={busy || props.disabled}>
          {props.submit}
        </button>
      </div>
    </form>
  )
}

/** Kesalahan tampilan tidak boleh berakhir dengan jendela kosong. Tanpa `retry`, hanya bagian ini yang digambar ulang. */
export class Guard extends Component<{ children: ReactNode; retry?: () => void }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError = (error: Error) => ({ error })
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="fatal">
        <h2>{t('Tampilan mengalami kesalahan')}</h2>
        <p>{t('Percakapanmu tetap tersimpan. Muat ulang untuk melanjutkan.')}</p>
        <pre>{`${error.message}\n${error.stack ?? ''}`}</pre>
        <button type="button" className="primary" onClick={this.props.retry ?? (() => this.setState({ error: undefined }))}>
          {t('Muat ulang')}
        </button>
      </div>
    )
  }
}
