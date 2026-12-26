// Menarik tab atau percakapan ke kiri atau kanan untuk membagi layar.
// Memakai pointer event: drag and drop HTML dimatikan Tauri supaya file dari luar bisa dilepas ke jendela.
import { useSyncExternalStore, type PointerEvent as Press } from 'react'
import { t, tr } from './i18n'
import { closeFloat, type Side } from './store'
import { Cut, Icon } from './ui'

interface Drag {
  label: string
  x: number
  y: number
  side: Side | null
}
let drag: Drag | null = null
const listeners = new Set<() => void>()
const update = (next: Drag | null) => {
  drag = next
  document.body.classList.toggle('dragging', !!next)
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener))

const area = () => document.getElementById('panes')!.getBoundingClientRect()
/** Sama dengan batas di extra.css: lebih sempit dari ini hanya satu sisi yang tampil. */
const NARROW = 700
function sideAt(x: number, y: number): Side | null {
  const r = area()
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null
  if (r.width <= NARROW) return 'full'
  // Ikuti pembatas yang bisa digeser bila layar sudah terbagi.
  const middle = document.querySelector('#panes [role=separator]')?.getBoundingClientRect().left ?? r.left + r.width / 2
  return x < middle ? 'left' : 'right'
}

/** Melepas mouse setelah menarik bukan klik. */
function swallowClick() {
  const swallow = (e: Event) => (e.preventDefault(), e.stopPropagation())
  addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => removeEventListener('click', swallow, true))
}

export function startDrag(e: Press<HTMLElement>, label: string, drop: (side: Side) => void) {
  if (e.button !== 0 || e.pointerType === 'touch') return
  const { clientX, clientY, pointerId, currentTarget: source } = e
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    if (!drag) {
      if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 7) return
      closeFloat()
      source.setPointerCapture(pointerId)
    }
    update({ label, x: e.clientX, y: e.clientY, side: sideAt(e.clientX, e.clientY) })
  }
  const finish = (cancelled = false) => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', stop)
    removeEventListener('blur', stop)
    removeEventListener('keydown', key, true)
    if (!drag) return
    update(null)
    // Dibatalkan dengan Escape: tombol mouse masih ditekan, jadi tunggu sampai dilepas.
    if (cancelled) addEventListener('pointerup', swallowClick, { once: true })
    else swallowClick()
  }
  const stop = () => finish()
  const up = () => {
    const side = drag?.side
    finish()
    if (side) drop(side)
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !drag) return
    e.preventDefault()
    e.stopPropagation()
    finish(true)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', stop)
  addEventListener('blur', stop)
  addEventListener('keydown', key, true)
}

const HINT: Record<Side, string> = { left: tr('Buka di kiri'), right: tr('Buka di kanan'), full: tr('Buka di sini') }
export function DragLayer() {
  const now = useSyncExternalStore(subscribe, () => drag)
  if (!now) return null
  const r = area()
  const middle = document.querySelector('#panes [role=separator]')?.getBoundingClientRect().left ?? r.left + r.width / 2
  const left = now.side === 'right' ? middle : r.left
  const right = now.side === 'left' ? middle : r.right
  return (
    <>
      {now.side && (
        <div id="dropSide" style={{ left, top: r.top, width: right - left, height: r.height }}>
          <div>
            <Icon name="columns" size={26} />
            {t(HINT[now.side])}
          </div>
        </div>
      )}
      <div id="dragGhost" style={{ transform: `translate(${now.x + 12}px, ${now.y + 10}px)` }}>
        <Icon name="chat" size={15} />
        <Cut>{now.label}</Cut>
      </div>
    </>
  )
}
