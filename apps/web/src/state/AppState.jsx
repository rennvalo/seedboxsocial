import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Api, getToken, setToken } from '../lib/api.js'
import { runNetworkCheck } from '../lib/networkCheck.js'
import { SCENARIOS } from '../lib/demo.js'
import { subscribeBoxes } from '../lib/p2p.js'

const Ctx = createContext(null)

const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v) } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

export function AppStateProvider ({ children }) {
  const [demoMode, setDemoModeRaw] = useState(() => load('sbs.demoMode', import.meta.env.VITE_DEFAULT_DEMO !== 'false'))
  const [scenario, setScenarioRaw] = useState(() => load('sbs.scenario', 'home'))
  const [network, setNetwork] = useState({ kind: 'checking', results: null })
  const [member, setMember] = useState(null)
  const [spinRequests, setSpinRequests] = useState([])
  const [boxes, setBoxes] = useState([])
  const [dropOpen, setDropOpen] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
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

  const join = async (handle, displayName) => {
    const res = await Api.join(handle, displayName)
    setToken(res.token)
    setMember(res.member)
    return res.member
  }
  const signOut = () => { setToken(null); setMember(null); setSpinRequests([]) }

  // In demo mode, the network badge follows the chosen scenario.
  const effectiveNetwork = demoMode
    ? { kind: SCENARIOS[scenario]?.network || 'home', simulated: true, results: network.results }
    : network

  const value = useMemo(() => ({
    demoMode, setDemoMode, scenario, setScenario,
    network: effectiveNetwork, realNetwork: network, recheckNetwork,
    member, refreshMe, join, signOut, spinRequests,
    boxes,
    dropOpen, setDropOpen, joinOpen, setJoinOpen,
    toast, notify: (text, opts = {}) => setToast({ text, ...opts, id: Math.random() })
  }), [demoMode, scenario, network, effectiveNetwork.kind, member, spinRequests, boxes, dropOpen, joinOpen, toast]) // eslint-disable-line react-hooks/exhaustive-deps

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useApp = () => useContext(Ctx)
