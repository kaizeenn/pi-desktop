import { useEffect, useState } from 'react'
import { api } from './api'
import { MODES, openModels, openModes } from './Menus'
import { t } from './i18n'
import { modelName, openPage, projectName, set, shortPath, useApp, type Tab } from './store'
import { Cap, ModelIcon, Option, Spacer, Tool } from './ui'

export function Panel({ tab }: { tab: Tab }) {
  return (
    <>
      <div className="row hd">
        <h3>{t('Detail proyek')}</h3>
        <Spacer />
        <Tool action="info" icon="x" label={t('Tutup panel')} onClick={() => set({ panel: '' })} />
      </div>
      <Details tab={tab} />
    </>
  )
}

function Details({ tab }: { tab: Tab }) {
  const { rules, models } = useApp()
  const [trusted, setTrusted] = useState(false)
  useEffect(() => void api.trustedFolders().then((list) => setTrusted(list.some((f) => tab.cwd === f || tab.cwd.startsWith(`${f}/`))), () => {}), [tab.cwd])
  const model = tab.model && models.length ? modelName(tab.model) : t('Belum ada model')
  return (
    <>
      <h3>{tab.cwd ? projectName(tab.cwd) : t('Belum ada proyek')}</h3>
      <p className="path">{shortPath(tab.cwd)}</p>
      <Cap>{t('Konteks tab')}</Cap>
      <Option action="models" icon={<ModelIcon name={model} />} text={model} onClick={(e) => openModels(e.currentTarget)} />
      <Option action="perms" icon="shield" text={t(MODES.find(([mode]) => mode === rules.mode)![1])} onClick={(e) => openModes(e.currentTarget)} />
      <Option action="security" icon="folder" text={trusted ? t('Folder tepercaya') : t('Belum dipercaya')} onClick={() => openPage(3)} />
      <Cap>{t('Personalisasi')}</Cap>
      <Option action="page:5" icon="file" text={t('Instruksi proyek')} onClick={() => openPage(5)} />
      <Option action="page:7" icon="plug" text={t('Koneksi MCP')} onClick={() => openPage(7)} />
      <Option action="page:8" icon="slash" text={t('Prompt tersimpan')} onClick={() => openPage(8)} />
    </>
  )
}
