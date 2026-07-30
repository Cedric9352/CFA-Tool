import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles.css'
import './cfa-markers.css'
import App from './App'
import { createTauriBackend, isTauriRuntime } from './lib/tauri'
import { createPreviewBackend } from './preview/backend'

const backend = isTauriRuntime() ? createTauriBackend() : createPreviewBackend()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App backend={backend} />
  </StrictMode>,
)
