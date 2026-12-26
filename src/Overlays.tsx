import { useEffect, useLayoutEffect, useRef } from 'react'
import { t } from './i18n'
import { closeFloat, closeModal, set, useApp } from './store'
import { Spacer, Tool } from './ui'

// WebKitGTK lama belum punya popover; ui.css menyediakan kelas `.visible` sebagai gantinya.
function conceal(el: HTMLElement) {
  if (!el.hidePopover) el.classList.remove('visible')
  else if (el.matches(':popover-open')) el.hidePopover()
}
const show = (el: HTMLElement) => {
  conceal(el)
  if (el.showPopover) el.showPopover()
  else el.classList.add('visible')
}

function Float() {
  const { float } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const anchor = float?.anchor
  useLayoutEffect(() => {
    if (!anchor) return conceal(ref.current!)
    show(ref.current!)
    const outside = (e: PointerEvent) => {
      const target = e.target as Node
      if (!ref.current!.contains(target) && !anchor.contains(target)) closeFloat()
    }
    addEventListener('pointerdown', outside)
    addEventListener('resize', closeFloat)
    return () => {
      removeEventListener('pointerdown', outside)
      removeEventListener('resize', closeFloat)
    }
  }, [anchor])
  useLayoutEffect(() => {
    const el = ref.current!
    if (!anchor) return
    const r = anchor.getBoundingClientRect()
    const [w, h] = [el.offsetWidth, el.offsetHeight]
    const below = r.bottom + h + 10 < innerHeight && r.y < innerHeight * 0.6
    el.style.left = `${Math.max(8, Math.min(r.x + r.width / 2 - w / 2, innerWidth - w - 10))}px`
    el.style.top = `${Math.max(8, Math.min(innerHeight - h - 10, below ? r.bottom + 7 : r.y - h - 7))}px`
  })
  return (
    <div
      id="float"
      popover="manual"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const list = [...ref.current!.querySelectorAll<HTMLElement>('button, input')]
        const step = e.key === 'ArrowDown' ? 1 : -1
        list[(list.indexOf(e.target as HTMLElement) + step + list.length) % list.length]?.focus()
        e.preventDefault()
      }}
    >
      {float?.render()}
    </div>
  )
}

function Modal() {
  const { modal } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    if (!modal) return el.close()
    if (!el.open) el.showModal()
    el.scrollTop = 0
    el.querySelector<HTMLElement>('.body input, .body textarea, .body select')?.focus()
  }, [modal])
  return (
    <dialog id="modal" ref={ref} onCancel={dismiss(closeModal)} onPointerDown={backdrop(closeModal)}>
      {modal && (
        <>
          <div className="row hd">
            <h2>{modal.title}</h2>
            <Spacer />
            <Tool action="dismiss" icon="x" label={t('Tutup')} size={20} onClick={closeModal} />
          </div>
          <div className="body" key={modal.key}>
            {modal.body}
          </div>
        </>
      )}
    </dialog>
  )
}
export const dismiss = (close: () => void) => (e: { preventDefault: () => void }) => {
  e.preventDefault()
  close()
}
export const backdrop = (close: () => void) => (e: React.PointerEvent<HTMLDialogElement>) => {
  if (e.target !== e.currentTarget) return
  const r = e.currentTarget.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
}

function Notice() {
  const { notice } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (notice) show(ref.current!)
    else conceal(ref.current!)
  }, [notice])
  return (
    <div id="notice" role="status" popover="manual" ref={ref} onClick={() => set({ notice: '' })}>
      {notice}
    </div>
  )
}

export const Overlays = () => (
  <>
    <Modal />
    <Float />
    <Notice />
  </>
)
