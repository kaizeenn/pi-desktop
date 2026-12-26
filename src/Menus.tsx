// Pilihan yang dipakai bersama oleh kolom pesan, panel, dan Pengaturan.
import { useState } from 'react'
import type { Mode } from './api'
import { t, tr } from './i18n'
import { closeFloat, current, getState, modelKey, modelName, openFloat, openPage, pickModel, setMode, useApp } from './store'
import { Cap, Find, Icon, ModelIcon, Option } from './ui'

export const LEVELS: Record<string, string> = {
  off: tr('Tanpa berpikir'), minimal: tr('Minimal'), low: tr('Rendah'), medium: tr('Sedang'), high: tr('Tinggi'),
  xhigh: tr('Sangat tinggi'), max: tr('Maksimal')
}
export const MODES: [Mode, string, string][] = [
  ['ask', tr('Tanya dulu'), tr('Tanyakan sebelum mengedit atau menjalankan perintah.')],
  ['edits', tr('Izinkan edit'), tr('Edit diperbolehkan. Perintah lainnya tetap ditanyakan.')],
  ['auto', tr('Otomatis'), tr('Semua tindakan diizinkan kecuali yang ditolak.')]
]

function ModelMenu() {
  const { models, prefs } = useApp()
  const tab = current()!
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = models
    .filter((m) => words.every((w) => `${m.provider} ${m.id} ${m.name}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(prefs.faves.includes(modelKey(b))) - Number(prefs.faves.includes(modelKey(a))))
  return (
    <>
      <Cap>{t('Model untuk tab ini')}</Cap>
      {models.length > 8 && <Find autoFocus label={t('Cari model')} value={query} onChange={(e) => setQuery(e.target.value)} />}
      {found.slice(0, 60).map((m) => (
        <Option
          key={modelKey(m)} action="chooseModel" icon={<ModelIcon name={modelName(m)} />} text={modelName(m)}
          extra={
            <>
              <small>{m.provider}</small>
              {prefs.faves.includes(modelKey(m)) && <Icon name="star" size={14} cls="fav" />}
            </>
          }
          tick={!!tab.model && modelKey(m) === modelKey(tab.model)}
          onClick={() => (closeFloat(), pickModel(m))}
        />
      ))}
      {!found.length && <p>{models.length ? t('Tidak ada model yang cocok.') : t('Belum ada model. Hubungkan provider dulu.')}</p>}
      <hr />
      <Option action="page:2" icon="gear" text={t('Model dan provider')} onClick={() => openPage(2)} />
    </>
  )
}
export const openModels = (el: Element) => openFloat(el, () => <ModelMenu />)
export const openModes = (el: Element) =>
  openFloat(el, () => (
    <>
      <Cap>{t('Mode izin')}</Cap>
      {MODES.map(([mode, name]) => (
        <Option key={mode} action={`choosePerm:${mode}`} icon="shield" text={t(name)} tick={getState().rules.mode === mode} onClick={() => (closeFloat(), setMode(mode))} />
      ))}
      <hr />
      <Option action="security" icon="gear" text={t('Atur izin perintah')} onClick={() => openPage(3)} />
    </>
  ))

export const combo = (e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; key: string }) =>
  [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.key.length === 1 ? e.key.toUpperCase() : e.key]
    .filter(Boolean)
    .join(' ')
