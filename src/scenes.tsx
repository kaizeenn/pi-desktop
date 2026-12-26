import { memo } from 'react'
import { tr } from './i18n'

const files = import.meta.glob<string>('./pemandangan/*.webp', { eager: true, query: '?url', import: 'default' })
const image = (name: string) => `url(${files[`./pemandangan/${name}.webp`]})`
const time = (day: boolean) => (day ? 'siang' : 'malam')

/** Pemandangan bawaan memakai gambar di ui.css; lainnya digambar oleh `art/pemandangan.py`. */
export const SCENES: [string, string][] = [
  ['pegunungan', tr('Pegunungan')], ['pantai', tr('Pantai')], ['kota', tr('Kota')], ['salju', tr('Salju')], ['angkasa', tr('Angkasa')]
]
export const sceneOf = (id: string) => (SCENES.some(([known]) => known === id) ? id : 'pegunungan')
export const thumbnail = (id: string, day: boolean) => image(`${sceneOf(id)}-${time(day)}-kecil`)

const list = (count: number, style: (i: number) => React.CSSProperties) => Array.from({ length: count }, (_, i) => style(i))
/** Bintang berkelip di bagian langit yang kosong: dari `left` selebar `width`, sampai kedalaman `bottom` (persen). */
const stars = (count: number, left: number, width: number, bottom: number) =>
  list(count, (i) => ({ left: `${left + ((i * 127.2) % width)}%`, top: `${(i * i * 19 + 7) % bottom}%`, animationDelay: `${-((i % 17) * 0.47)}s` }))
const STARS: Record<string, React.CSSProperties[]> = {
  pegunungan: stars(47, 0, 98, 43), pantai: stars(24, 14, 70, 30), kota: stars(22, 20, 62, 30), salju: stars(26, 9, 82, 46), angkasa: stars(44, 0, 98, 66)
}
const PETALS = list(9, (i) => ({
  left: `${72 + ((i * 37) % 27)}%`, top: `${50 + ((i * 13) % 16)}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${12 + (i % 4) * 2}s`
}))
const FLAKES = list(42, (i) => ({
  left: `${(i * 61.8) % 100}%`, width: 3 + (i % 3), height: 3 + (i % 3), opacity: 0.7 + (i % 4) * 0.1, animationDelay: `${-((i * 3.7) % 17)}s`, animationDuration: `${11 + (i % 5) * 2}s`
}))
const glints = (left: number) => list(16, (i) => ({ left: `${left + ((i * 7.3) % 17)}%`, top: `${58 + ((i * 11) % 26)}%`, width: 5 + (i % 4) * 4, animationDelay: `${-((i * 0.83) % 4.8)}s` }))
const GLINTS = { siang: glints(65), malam: glints(53) }
/** Letak papan neon di gambar kota (persen), dengan warnanya. */
const NEON: [number, number, string][] = [[7, 38, '#ff6fae'], [18.4, 80, '#6fe3ff'], [80.3, 75, '#ffcf5e'], [93.6, 34, '#7f9bff']]

const Birds = () => (
  <div className="birds">
    <i />
    <i />
    <i />
  </div>
)
const Stars = ({ id }: { id: string }) => (
  <div id="stars">
    {STARS[id].map((style, i) => (
      <i key={i} style={style} />
    ))}
    <b />
    <b />
  </div>
)

/** Benda yang bergerak di atas gambar. Letaknya dalam persen gambar, jadi ikut saat jendela diubah ukurannya. */
function Life({ id, day }: { id: string; day: boolean }) {
  if (id === 'pantai')
    return (
      <>
        {GLINTS[time(day)].map((style, i) => (
          <i key={i} className="glint" style={style} />
        ))}
        <div className="boat" style={{ backgroundImage: image(`perahu-${time(day)}`) }} />
        {day && <Birds />}
      </>
    )
  if (id === 'kota')
    return day ? (
      <>
        <Birds />
        <div className="balloon" style={{ backgroundImage: image('balon') }} />
      </>
    ) : (
      <>
        {NEON.map(([left, top, color], i) => (
          <i key={i} className="neon" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${-i * 1.3}s`, background: `radial-gradient(closest-side, ${color}, transparent)` }} />
        ))}
        <div className="plane">
          <i />
        </div>
      </>
    )
  if (id === 'salju')
    return FLAKES.map((style, i) => <i key={i} className="flake" style={style} />)
  return <div className="astronaut" style={{ backgroundImage: image('astronaut') }} />
}

/** Malam di tema gelap, siang di tema terang, untuk setiap pemandangan. */
export const Scene = memo(({ id, day }: { id: string; day: boolean }) => {
  const cls = day ? 'day' : ''
  if (id !== 'pegunungan')
    return (
      <div id="scene" className={`${cls} other ${id}`} aria-hidden="true">
        <div id="sky">
          <div className="world" style={{ backgroundImage: image(`${id}-${time(day)}`) }}>
            <Life id={id} day={day} />
          </div>
        </div>
        {!day && <Stars id={id} />}
      </div>
    )
  return day ? (
    <div id="scene" className="day" aria-hidden="true">
      <div id="sky">
        <div className="sun" />
        <div className="clouds" />
        <Birds />
        <div className="land" />
        {PETALS.map((style, i) => (
          <b key={i} className="petal" style={style} />
        ))}
      </div>
    </div>
  ) : (
    <div id="scene" aria-hidden="true">
      <div id="sky" />
      <Stars id={id} />
    </div>
  )
})
