import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Guard } from './ui'
import './ui.css'
import './extra.css'

createRoot(document.getElementById('root')!).render(
  <Guard retry={() => location.reload()}>
    <App />
  </Guard>
)
