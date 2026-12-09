import { Routes, Route } from 'react-router'
import Header from './components/Header.jsx'
import DropReelModal from './components/DropReelModal.jsx'
import OfflineBanner from './components/OfflineBanner.jsx'
import Toast from './components/Toast.jsx'
import Guide from './pages/Guide.jsx'
import Deck from './pages/Deck.jsx'
import Profile from './pages/Profile.jsx'
import NetworkPage from './pages/NetworkPage.jsx'
import NotFound from './pages/NotFound.jsx'
import { useApp } from './state/AppState.jsx'

export default function App () {
  const { dropOpen } = useApp()
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <OfflineBanner />
        <Routes>
          <Route path="/" element={<Guide />} />
          <Route path="/watch/:slug" element={<Deck />} />
          <Route path="/member/:handle" element={<Profile />} />
          <Route path="/signal-check" element={<NetworkPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="border-t border-line py-6 text-center font-mono text-[11px] text-ink-faint">
        SEEDBOXSOCIAL · PUBLIC ACCESS FOR YOUR HOME VIDEOS · PLEASE BE KIND, REWIND
      </footer>
      {dropOpen && <DropReelModal />}
      <Toast />
    </div>
  )
}
