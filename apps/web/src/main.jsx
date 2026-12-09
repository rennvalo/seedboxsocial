import './lib/polyfills.js'
import { StrictMode } from 'react'
import { reloadForUpdate } from './lib/update.js'

// After the site is updated, a tab opened earlier still asks for the old
// build's files, which no longer exist. Reload once to pick up the new build
// (guarded, so a real outage can't cause a reload loop).
window.addEventListener('vite:preloadError', e => { if (reloadForUpdate()) e.preventDefault() })
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.jsx'
import { AppStateProvider } from './state/AppState.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppStateProvider>
        <App />
      </AppStateProvider>
    </BrowserRouter>
  </StrictMode>
)
