import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Api, getToken, setToken } from '../lib/api.js'
import { runNetworkCheck } from '../lib/networkCheck.js'
import { SCENARIOS } from '../lib/demo.js'
import { subscribeBoxes } from '../lib/p2p.js'

const Ctx = createContext(null)

const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

/**
 * Demo / Simulated Signal mode is for showing the site without real peers.
 * It has no switch in the interface: open any page with ?demo=1 to turn it on
 * and ?demo=0 to turn it off (remembered in this browser).
 */
function initialDemo () {
  try {
    const q = new URLSearchParams(location.search).get('demo')
    if (q === '1' || q === '0') { save('sbs.demoMode', q === '1'); return q === '1' }
  } catch {}
  return load('sbs.demoMode', import.meta.env.VITE_DEFAULT_DEMO === 'true')
}

/** Turn a display name into an available-looking handle: "Ann Lee" -> "ann_lee". */
function handleFrom (name) {
  const base = name.normalize('NFKD').replace(/[^\w\s]/g, '').trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 18)
  return base.length >= 3 ? base : `viewer${base}`.slice(0, 18)
}

export function AppStateProvider ({ children }) {
  const [demoMode, setDemoModeRaw] = useState(initialDemo)
  const [scenario, setScenarioRaw] = useState(() => load('sbs.scenario', 'home'))
  const [network, setNetwork] = useState({ kind: 'checking', results: null })
  const [member, setMember] = useState(null)
  const [spinRequests, setSpinRequests] = useState([])
  const [boxes, setBoxes] = useState([])
  const [dropOpen, setDropOpen] = useState(false)
  const [toast, setToast] = useState(null)

  const setDemoMode = v => { setDemoModeRaw(v); save('sbs.demoMode', v) }
  const setScenario = v => { setScenarioRaw(v); save('sbs.scenario', v) }

  const recheckNetwork = useCallback(async () => {
    setNetwork({ kind: 'checking', results: null })
    try { setNetwork(await runNetworkCheck()) } catch (err) { setNetwork({ kind: 'error', error: err.message, results: null }) }
  }, [])

  const refreshMe = useCallback(async () => {
    if (!getToken()) { setMember(null); setSpinRequests([]); return }
    try {
      const me = await Api.me()
      setMember(me.member)
      setSpinRequests(me.spinRequests || [])
    } catch (err) {
      if (err.status === 401) { setToken(null); setMember(null) }
    }
  }, [])

  useEffect(() => { recheckNetwork() }, [recheckNetwork])
  useEffect(() => {
    // Set by main.jsx when it reloaded the page to pick up a site update.
    if (sessionStorage.getItem('sbs.updated')) {
      sessionStorage.removeItem('sbs.updated')
      setToast({ text: 'The site was just updated, so we refreshed it. If you were sharing a video, please choose it again.', ms: 8000, id: Math.random() })
    }
  }, [])
  useEffect(() => {
    refreshMe()
    const t = setInterval(refreshMe, 60_000)
    return () => clearInterval(t)
  }, [refreshMe])
  useEffect(() => subscribeBoxes(setBoxes), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.ms || 4000)
    return () => clearTimeout(t)
  }, [toast])

  /** No sign-up step: the first time someone shares, their name becomes their membership. */
  const ensureMember = async (displayName) => {
    if (member) return member
    const name = displayName.trim().slice(0, 48)
    const base = handleFrom(name)
    for (let i = 0; i < 6; i++) {
      const handle = i === 0 ? base : `${base}_${Math.floor(Math.random() * 9000 + 1000)}`
      try {
        const res = await Api.join(handle, name)
        setToken(res.token)
        setMember(res.member)
        return res.member
      } catch (err) {
        if (err.status !== 409) throw err
      }
    }
    throw new Error('Could not set you up. Please try again.')
  }

  // In demo mode, the network status follows the chosen scenario.
  const effectiveNetwork = demoMode
    ? { kind: SCENARIOS[scenario]?.network || 'home', simulated: true, results: network.results }
    : network

  const value = useMemo(() => ({
    demoMode, setDemoMode, scenario, setScenario,
    network: effectiveNetwork, realNetwork: network, recheckNetwork,
    member, refreshMe, ensureMember, spinRequests,
    boxes,
    dropOpen, setDropOpen,
    toast, notify: (text, opts = {}) => setToast({ text, ...opts, id: Math.random() })
  }), [demoMode, scenario, network, effectiveNetwork.kind, member, spinRequests, boxes, dropOpen, toast]) // eslint-disable-line react-hooks/exhaustive-deps

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useApp = () => useContext(Ctx)
