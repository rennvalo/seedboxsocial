import { useApp } from '../state/AppState.jsx'

export default function Toast () {
  const { toast } = useApp()
  if (!toast) return null
  return (
    <div key={toast.id} role="status" className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-lg border border-amber/40 bg-slate-card px-4 py-2.5 font-mono text-xs text-amber shadow-2xl glow-amber">
      {toast.text}
    </div>
  )
}
