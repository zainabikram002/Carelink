import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { readChartRevision, watchChartSignals } from '../../data'
import type { createScopedPatientReads } from './backend/shared-workplace-port'

type Read = ReturnType<typeof createScopedPatientReads>['chart']
type Snapshot = Awaited<ReturnType<Read>>
type State = { kind: 'loading' | 'denied' } | { kind: 'ready'; data: Snapshot }

// Realtime is the fast path. Bound display time when a message is lost, even
// if a slow HTTP response arrives after the last successful check.
const checkInterval = 400
const maxRevisionAge = 900

// The parent is keyed by actor, workplace, patient, visit and access grant.
// Keep clinical data local to that mount, never in a reusable query cache.
export function useVerifiedChart(read: Read, grantId: string, grantExpiry: string, ended: boolean) {
  const [chart, setChart] = useState<State>({ kind: 'loading' })
  const [revision, setRevision] = useState(0)
  const controls = useRef<{ refresh: () => void; lock: () => void }>()
  const latest = useRef(read)
  useLayoutEffect(() => { latest.current = read })

  useLayoutEffect(() => {
    if (ended) return
    let generation = 0
    let locked = false
    let connected = false
    let joinTimeout: number
    let deadline = Date.parse(grantExpiry)
    let previous: Snapshot | undefined
    let poll: number
    let timeout: number
    let expiry: number
    let checkTimer: number
    let staleTimer: number
    let cycle: AbortController | undefined
    const setup = new AbortController()
    let markerId: string
    let version: string | undefined
    let freshUntil = 0
    let stop: (() => void) | undefined

    function clear() {
      generation++
      cycle?.abort()
      cycle = undefined
      version = undefined
      window.clearTimeout(checkTimer)
      window.clearTimeout(staleTimer)
      window.clearTimeout(poll)
      window.clearTimeout(timeout)
      window.clearTimeout(expiry)
      previous = undefined
    }
    function lock() {
      locked = true
      setup.abort()
      window.clearTimeout(joinTimeout)
      clear()
      stop?.()
      stop = undefined
      setChart({ kind: 'denied' })
    }
    function armExpiry() {
      window.clearTimeout(expiry)
      expiry = window.setTimeout(lock, deadline - Date.now())
    }
    async function checkVersion(signal: AbortSignal) {
      const started = performance.now()
      try {
        if (!readChartRevision) return lock()
        const next = await readChartRevision(grantId, signal)
        if (signal.aborted) return
        const now = performance.now()
        if (now >= freshUntil || next.id !== markerId) return lock()
        // A missed event invalidates both rendered data and in-flight reads.
        if (version && version !== next.revision) return flushSync(resume)
        const first = !version
        version = next.revision
        freshUntil = started + maxRevisionAge
        window.clearTimeout(staleTimer)
        staleTimer = window.setTimeout(lock, freshUntil - now)
        checkTimer = window.setTimeout(() => void checkVersion(signal), Math.max(0, started + checkInterval - now))
        if (first) void verify()
      } catch {
        if (!signal.aborted) lock()
      }
    }
    async function verify() {
      if (locked || !connected || document.hidden || !version || !cycle || !readChartRevision) return
      const signal = cycle.signal
      if (!Number.isFinite(deadline) || deadline <= Date.now() || !navigator.onLine) return lock()
      const request = ++generation
      window.clearTimeout(poll)
      window.clearTimeout(timeout)
      timeout = window.setTimeout(lock, 5000)
      try {
        const data = await latest.current()
        if (request !== generation) return
        // A permission change during a chart load must not flash the old data.
        const confirmed = await readChartRevision(grantId, signal)
        if (request !== generation) return
        if (performance.now() >= freshUntil || confirmed.id !== markerId) return lock()
        if (confirmed.revision !== version) return flushSync(resume)
        window.clearTimeout(timeout)
        deadline = Math.min(deadline, Date.parse(data.route.expiresAt))
        if (!Number.isFinite(deadline) || deadline <= Date.now()) return lock()
        armExpiry()
        // Drop previews, medication lists and in-flight child state on removal.
        const visible = new Set(data.records.map(record => record.id))
        if (previous?.records.some(record => !visible.has(record.id))) {
          setRevision(value => value + 1)
        }
        previous = data
        setChart({ kind: 'ready', data })
        poll = window.setTimeout(verify, 5000)
      } catch {
        if (request === generation) lock()
      }
    }
    function conceal() {
      clear()
      if (!locked) {
        setRevision(value => value + 1)
        setChart({ kind: 'loading' })
      }
    }
    function resume() {
      conceal()
      if (!locked && connected && !document.hidden) {
        if (!Number.isFinite(deadline) || deadline <= Date.now() || !navigator.onLine) return lock()
        armExpiry()
        cycle = new AbortController()
        freshUntil = performance.now() + maxRevisionAge
        staleTimer = window.setTimeout(lock, maxRevisionAge)
        void checkVersion(cycle.signal)
      }
    }

    controls.current = { refresh: () => void verify(), lock }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pagehide', conceal)
    window.addEventListener('pageshow', resume)
    window.addEventListener('offline', lock)
    // Subscribe before the first read. An interrupted stream cannot authorize
    // display, even if a prior poll completes successfully during reconnection.
    async function subscribe() {
      if (!watchChartSignals || !readChartRevision) return lock()
      joinTimeout = window.setTimeout(lock, 20000)
      const marker = await readChartRevision(grantId, setup.signal)
      if (setup.signal.aborted) return
      markerId = marker.id
      stop = watchChartSignals(markerId, signal => {
        if (locked) return
        if (signal === 'disconnected') {
          connected = false
          flushSync(conceal)
          window.clearTimeout(joinTimeout)
          joinTimeout = window.setTimeout(lock, 20000)
          return
        }
        if (signal === 'ready') {
          connected = true
          window.clearTimeout(joinTimeout)
        }
        // Commit removal of the old DOM before an asynchronous read can settle.
        if (signal === 'changed') flushSync(resume)
        else resume()
      })
    }
    void subscribe().catch(() => { if (!setup.signal.aborted) lock() })
    return () => {
      locked = true
      setup.abort()
      window.clearTimeout(joinTimeout)
      stop?.()
      clear()
      controls.current = undefined
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pagehide', conceal)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('offline', lock)
    }
  }, [grantId, grantExpiry, ended])

  return { chart, revision, refresh: () => controls.current?.refresh(), lock: () => controls.current?.lock() }
}
